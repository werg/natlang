#!/usr/bin/env python3
"""Build and train on Multi-Item Prompt Meta-Learning Pools (Few-Support -> Many-Query).

Curates real-world task datasets where EACH natural-language prompt/instruction defines one
reusable NatLang callable lambda ``f(input: string): string`` that processes MANY diverse
individual argument items (hundreds to thousands of distinct ``(input -> target)`` pairs):

  1. Super-NaturalInstructions / NIV2 (``Muennighoff/natural-instructions``, 757 train + 119 held test prompts)
  2. BIG-Bench (``tasksource/bigbench``, 167 diverse symbolic/reasoning/linguistic prompts)
  3. BIG-Bench Hard (``Joschka/big_bench_hard``, 27 hard algorithmic/multi-step reasoning prompts)

Designed specifically for sample-efficient NatLang meta-learning with an **asymmetric
few-support / many-query split**:
  - **Few samples for inner adaptation input** (default ``support_worlds=3``),
  - **Many diverse samples for outer meta-loss** (default ``query_worlds=12``, 4x support),
  - **Strict family-level held-out evaluation** (disjoint unseen prompts, ``dev_worlds=12`` + ``confirm_worlds=8``),
  - **Output-only supervision** (``target_weights = 0`` on prompt/arguments, ``1`` on assistant output),
  - **Anti-memorization filter** requiring high unique-target diversity per family so no prompt
    family collapses to trivial constant-label memorization.

Subcommands:
  build  --out DIR --checkpoint CKPT.pt [--base BASE_DIR] [--max-train-families 80] [--max-held-families 24]
  train  --pool DIR --out DIR --checkpoint CKPT.pt [--base BASE_DIR] [--outer-steps 100]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import time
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

from natlang_neuralese.data.native_graph_schema import SCHEMA as GRAPH_SCHEMA  # noqa: E402
from natlang_neuralese.tune.learned import meta_bank as MB  # noqa: E402

MULTI_ITEM_SUMMARY_SCHEMA = 'natlang.multi-item-meta-pool-summary/1'

# Concise canonical task definitions for BIG-Bench Hard tasks (which store question/target pairs).
BBH_TASK_PROMPTS: dict[str, str] = {
    'boolean_expressions': 'Evaluate the given boolean logic expression and output only the final truth value (True or False).',
    'causal_judgement': 'Determine whether the described action caused the outcome according to ordinary causal judgment. Answer Yes or No.',
    'date_understanding': 'Infer the exact requested calendar date (MM/DD/YYYY) from the temporal clues in the input.',
    'disambiguation_qa': 'Clarify the pronoun reference in the sentence and choose the exact matching option.',
    'dyck_languages': 'Complete the properly nested closing bracket sequence for the given prefix of Dyck brackets.',
    'formal_fallacies': 'Determine whether the given argument is deductively valid or invalid.',
    'geometric_shapes': 'Identify the geometric shape drawn by the given SVG path specification.',
    'hyperbaton': 'Identify which sentence uses the standard English adjective order.',
    'logical_deduction_five_objects': 'Deduce the exact ordering of the five objects from the relational clues.',
    'logical_deduction_seven_objects': 'Deduce the exact ordering of the seven objects from the relational clues.',
    'logical_deduction_three_objects': 'Deduce the exact ordering of the three objects from the relational clues.',
    'movie_recommendation': 'Select the movie most similar to the listed reference movies.',
    'multistep_arithmetic_two': 'Compute the exact integer value of the multi-step arithmetic expression.',
    'navigate': 'Follow the movement instructions and determine whether you return to the exact starting point (Yes or No).',
    'object_counting': 'Count the total number of requested objects mentioned in the list and output the exact integer.',
    'penguins_in_a_table': 'Answer the question using the table of penguins and any stated additions or removals.',
    'reasoning_about_colored_objects': 'Answer the question about the positions and colors of the objects on the surface.',
    'ruin_names': 'Choose the single-character humorous edit that best ruins the given artist or movie name.',
    'salient_translation_error_detection': 'Identify the category of translation error present in the translated sentence.',
    'snarks': 'Determine which of the two statements is sarcastic.',
    'sports_understanding': 'Determine whether the sports statement is plausible (yes) or implausible (no).',
    'temporal_sequences': 'Determine the time window during which the person could have visited the location.',
    'tracking_shuffled_objects_five_objects': 'Track the sequence of pairwise swaps across five objects and report the final assignment.',
    'tracking_shuffled_objects_seven_objects': 'Track the sequence of pairwise swaps across seven objects and report the final assignment.',
    'tracking_shuffled_objects_three_objects': 'Track the sequence of pairwise swaps across three objects and report the final assignment.',
    'web_of_lies': 'Evaluate the chain of truth-tellers and liars and determine whether the target person tells the truth (Yes or No).',
    'word_sorting': 'Sort the given list of words in exact alphabetical order, separated by single spaces.',
}


def _slug(name: str) -> str:
    clean = re.sub(r'[^a-zA-Z0-9_]+', '_', str(name or 'task')).strip('_').lower()
    return clean[:80] or 'task'


def _stable_hash(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def format_natlang_call_messages(
    *,
    family_id: str,
    prompt_definition: str,
    argument_input: str,
) -> list[dict[str, str]]:
    """Format one ``(prompt_definition, argument_input)`` pair as a canonical NatLang lambda call.

    Uses the exact ``You are inside this call:`` header structure so the resulting rows work for BOTH
    ``BankMetaLearner`` (continuous shared LoRA bank + Meta-SGD) AND ``CompiledSiteHead`` (Mode-P soft-state
    + LoRA compiler + FO-MAML).
    """
    fn_name = _slug(family_id)
    definition = str(prompt_definition or '').strip()
    arg_payload = json.dumps({'input': str(argument_input or '').strip()}, ensure_ascii=False)
    user_content = (
        f'You are inside this call: {fn_name}(input: string): string\n'
        f'Instructions:\n{definition}\n\n'
        f'Arguments:\n{arg_payload}'
    )
    return [
        {
            'role': 'system',
            'content': 'Execute the NatLang callable precisely according to its Instructions and return only the exact result.',
        },
        {'role': 'user', 'content': user_content},
    ]


def build_output_only_graph_row(
    *,
    tokenizer: Any,
    tokenizer_fingerprint: str,
    family_id: str,
    world_id: str,
    prompt_definition: str,
    argument_input: str,
    target_output: str,
    source_name: str,
    max_tokens: int = 1024,
) -> dict[str, Any] | None:
    """Render one ``(family, argument_item, target)`` into a verified output-only ``natlang.neuralese-native-graph/1`` row."""
    target_text = str(target_output or '').strip()
    input_text = str(argument_input or '').strip()
    if not target_text or not input_text:
        return None
    messages = format_natlang_call_messages(
        family_id=family_id,
        prompt_definition=prompt_definition,
        argument_input=input_text,
    )
    if hasattr(tokenizer, 'apply_chat_template'):
        try:
            rendered = tokenizer.apply_chat_template(
                messages,
                tokenize=True,
                add_generation_prompt=True,
            )
            if hasattr(rendered, 'get') and 'input_ids' in rendered:
                prompt_ids = list(rendered['input_ids'])
            elif hasattr(rendered, 'input_ids'):
                prompt_ids = list(rendered.input_ids)
            elif isinstance(rendered, list):
                prompt_ids = rendered
            else:
                prompt_ids = list(rendered)
            if prompt_ids and isinstance(prompt_ids[0], list):
                prompt_ids = prompt_ids[0]
        except Exception:
            prompt_text = f"{messages[0]['content']}\n\n{messages[1]['content']}\n\nResult:\n"
            prompt_ids = list(tokenizer.encode(prompt_text, add_special_tokens=True))
    else:
        prompt_text = f"{messages[0]['content']}\n\n{messages[1]['content']}\n\nResult:\n"
        prompt_ids = list(tokenizer.encode(prompt_text, add_special_tokens=True))

    target_ids = list(tokenizer.encode(target_text, add_special_tokens=False))
    eos_id = getattr(tokenizer, 'eos_token_id', None)
    if isinstance(eos_id, int) and (not target_ids or target_ids[-1] != eos_id):
        target_ids.append(eos_id)
    if not prompt_ids or not target_ids:
        return None
    total_len = len(prompt_ids) + len(target_ids)
    if total_len > int(max_tokens):
        return None

    token_ids = [int(t) for t in prompt_ids] + [int(t) for t in target_ids]
    # Strict output-only supervision (AGENTS.md): 0.0 on prompt/instructions/arguments, 1.0 on target output.
    target_weights = [0.0] * len(prompt_ids) + [1.0] * len(target_ids)
    graph = {
        'schema': GRAPH_SCHEMA,
        'id': f'mi:{family_id}:{world_id}',
        'split': 'train',
        'source_groups': [f'mi_family:{family_id}', f'mi_item:{family_id}:{world_id}'],
        'tokenizer_fingerprint': str(tokenizer_fingerprint),
        'supervision': 'assistant-output-only-v1',
        'nodes': [
            {
                'name': 'call:0',
                'token_ids': token_ids,
                'target_weights': target_weights,
            }
        ],
    }
    return {
        'family': family_id,
        'world': world_id,
        'graph': graph,
        'actor': {'kind': 'multi-item-prompt-dataset', 'source': source_name},
    }


def select_diverse_family_items(
    raw_items: Sequence[tuple[str, str]],
    *,
    max_items: int,
    min_unique_targets: int,
    seed: int = 0,
    family_salt: str = '',
) -> list[tuple[str, str]]:
    """Deterministically select diverse ``(input, target)`` items with unique inputs AND unique targets.

    Rejects families with fewer than ``min_unique_targets`` distinct outputs so meta-learning never
    wastes steps on trivial single-label memorization shortcuts.
    """
    deduped: list[tuple[str, str]] = []
    seen_inputs: set[str] = set()
    seen_targets: set[str] = set()
    ordered = sorted(
        ((str(inp).strip(), str(tgt).strip()) for inp, tgt in raw_items),
        key=lambda pair: _stable_hash(f'{seed}:{family_salt}:{pair[0]}||{pair[1]}'),
    )
    for inp, tgt in ordered:
        if not inp or not tgt:
            continue
        in_h = _stable_hash(inp)
        tg_h = _stable_hash(tgt)
        if in_h in seen_inputs or tg_h in seen_targets:
            continue
        seen_inputs.add(in_h)
        seen_targets.add(tg_h)
        deduped.append((inp, tgt))
        if len(deduped) >= int(max_items):
            break
    if len(deduped) < int(min_unique_targets):
        return []
    return deduped


def assemble_asymmetric_meta_pool(
    family_rows: Mapping[str, tuple[str, list[dict[str, Any]]]],
    *,
    support_worlds: int = 3,
    query_worlds: int = 12,
    dev_worlds: int = 12,
    confirm_worlds: int = 8,
    seed: int = 0,
) -> dict[str, Any]:
    """Build a ``natlang.bank-meta-pool/1`` dict with explicit few-support / many-query splits.

    ``family_rows`` maps ``family_id -> (role, rows)`` where ``role`` is ``'meta-train'`` or ``'held'``.
    Every meta-train family must have ``>= support_worlds + query_worlds`` distinct worlds; every held
    family must have ``>= support_worlds + dev_worlds + confirm_worlds`` distinct worlds.
    """
    pool: dict[str, Any] = {
        'schema': MB.POOL_SCHEMA,
        'seed': int(seed),
        'held_fraction': 0.0,
        'worlds': {
            'support': int(support_worlds),
            'query': int(query_worlds),
            'dev': int(dev_worlds),
            'confirmation': int(confirm_worlds),
        },
        'families': {},
    }
    n_train = 0
    n_held = 0
    for family_id in sorted(family_rows.keys(), key=lambda f: _stable_hash(f'{seed}:{f}')):
        role, rows = family_rows[family_id]
        if role not in ('meta-train', 'held'):
            raise ValueError(f'Invalid family role {role!r} for {family_id}')
        # Enforce strict target-digest uniqueness inside each family (matching MB.build_pool invariant).
        seen_digests: set[str] = set()
        distinct_rows: list[dict[str, Any]] = []
        for row in rows:
            td = MB.target_digest(row['graph'])
            if td in seen_digests:
                continue
            seen_digests.add(td)
            distinct_rows.append(row)
        need = (
            int(support_worlds) + int(dev_worlds) + int(confirm_worlds)
            if role == 'held'
            else int(support_worlds) + int(query_worlds)
        )
        if len(distinct_rows) < need:
            continue
        if role == 'held':
            splits = (
                ['train'] * int(support_worlds)
                + ['dev'] * int(dev_worlds)
                + ['confirmation'] * (len(distinct_rows) - int(support_worlds) - int(dev_worlds))
            )
            n_held += 1
        else:
            splits = ['train'] * len(distinct_rows)
            n_train += 1
        pool['families'][family_id] = {
            'role': role,
            'worlds': [
                {'world': row['world'], 'split': sp, 'rows': [row]}
                for row, sp in zip(distinct_rows, splits)
            ],
        }
    total = n_train + n_held
    pool['held_fraction'] = round(n_held / total, 4) if total else 0.0
    return pool


def _fetch_super_ni_families(
    *,
    max_train: int,
    max_held: int,
    items_per_family: int,
    min_unique_targets: int,
    seed: int,
) -> list[dict[str, Any]]:
    """Fetch diverse English multi-item prompt families from ``Muennighoff/natural-instructions``."""
    from huggingface_hub import HfApi, hf_hub_download

    api = HfApi()
    info = api.dataset_info('Muennighoff/natural-instructions')
    train_files = sorted(
        s.rfilename for s in (info.siblings or [])
        if s.rfilename.startswith('train/') and s.rfilename.endswith('.jsonl')
    )
    test_files = sorted(
        s.rfilename for s in (info.siblings or [])
        if s.rfilename.startswith('test/') and s.rfilename.endswith('.jsonl')
    )
    # Deterministic shuffle across task types for maximum breadth.
    train_files.sort(key=lambda f: _stable_hash(f'{seed}:ni-train:{f}'))
    test_files.sort(key=lambda f: _stable_hash(f'{seed}:ni-test:{f}'))

    # Skip pure non-English translation/script tasks when ASCII ratio is too low for clean English NatLang prompts.
    out: list[dict[str, Any]] = []
    for role, files, limit in (('meta-train', train_files, max_train), ('held', test_files, max_held)):
        collected = 0
        for rfile in files:
            if collected >= limit:
                break
            try:
                local_path = hf_hub_download('Muennighoff/natural-instructions', rfile, repo_type='dataset')
            except Exception:
                continue
            raw_pairs: list[tuple[str, str]] = []
            definition = ''
            task_name = Path(rfile).stem
            with open(local_path, 'r', encoding='utf-8') as fh:
                for line_idx, line in enumerate(fh):
                    if line_idx >= 1500:  # cap scan per file for fast curation
                        break
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        rec = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if not definition:
                        definition = str(rec.get('definition') or '').strip()
                        task_name = str(rec.get('task_name') or task_name).strip()
                    inp = str(rec.get('inputs') or '').strip()
                    tgt = rec.get('targets')
                    if isinstance(tgt, list):
                        tgt = str(tgt[0] if tgt else '').strip()
                    else:
                        tgt = str(tgt or '').strip()
                    if inp and tgt and len(inp) <= 2200 and len(tgt) <= 600:
                        raw_pairs.append((inp, tgt))
            if not definition:
                continue
            # Keep predominantly English/UTF-8 readable tasks for clean LFM3 tokenization.
            ascii_ratio = sum(1 for ch in definition if ord(ch) < 128) / max(1, len(definition))
            if ascii_ratio < 0.85:
                continue
            selected = select_diverse_family_items(
                raw_pairs,
                max_items=items_per_family,
                min_unique_targets=min_unique_targets,
                seed=seed,
                family_salt=task_name,
            )
            if not selected:
                continue
            out.append({
                'family_id': f'ni_{_slug(task_name)}',
                'role': role,
                'source': f'Muennighoff/natural-instructions:{rfile}',
                'definition': definition,
                'items': selected,
            })
            collected += 1
    return out


def _fetch_bigbench_families(
    *,
    max_train: int,
    max_held: int,
    items_per_family: int,
    min_unique_targets: int,
    seed: int,
) -> list[dict[str, Any]]:
    """Fetch diverse symbolic/reasoning multi-item prompt families from ``tasksource/bigbench``."""
    from huggingface_hub import HfApi, hf_hub_download
    import pyarrow.parquet as pq

    api = HfApi()
    info = api.dataset_info('tasksource/bigbench')
    train_files = sorted(
        s.rfilename for s in (info.siblings or [])
        if s.rfilename.endswith('train-00000-of-00001.parquet')
    )
    train_files.sort(key=lambda f: _stable_hash(f'{seed}:bb:{f}'))

    out: list[dict[str, Any]] = []
    n_train = 0
    n_held = 0
    for rfile in train_files:
        if n_train >= max_train and n_held >= max_held:
            break
        task_name = rfile.split('/', 1)[0]
        want_held = (int(_stable_hash(f'{seed}:bb-role:{task_name}')[:8], 16) % 4 == 0)
        if want_held and n_held >= max_held:
            want_held = False
        if not want_held and n_train >= max_train:
            if n_held < max_held:
                want_held = True
            else:
                break
        try:
            local_path = hf_hub_download('tasksource/bigbench', rfile, repo_type='dataset')
            tbl = pq.read_table(local_path)
        except Exception:
            continue
        if 'inputs' not in tbl.column_names or 'targets' not in tbl.column_names:
            continue
        raw_pairs: list[tuple[str, str]] = []
        n_rows = min(tbl.num_rows, 1200)
        inputs_col = tbl['inputs']
        targets_col = tbl['targets']
        for i in range(n_rows):
            inp = str(inputs_col[i].as_py() or '').strip()
            tval = targets_col[i].as_py()
            if isinstance(tval, list):
                tgt = str(tval[0] if tval else '').strip()
            else:
                tgt = str(tval or '').strip()
            if inp and tgt and len(inp) <= 2200 and len(tgt) <= 600:
                raw_pairs.append((inp, tgt))
        selected = select_diverse_family_items(
            raw_pairs,
            max_items=items_per_family,
            min_unique_targets=min_unique_targets,
            seed=seed,
            family_salt=task_name,
        )
        if not selected:
            continue
        definition = (
            f'Solve the "{task_name.replace("_", " ")}" task accurately for the provided input '
            'and output only the exact target answer.'
        )
        role = 'held' if want_held else 'meta-train'
        if role == 'held':
            n_held += 1
        else:
            n_train += 1
        out.append({
            'family_id': f'bb_{_slug(task_name)}',
            'role': role,
            'source': f'tasksource/bigbench:{rfile}',
            'definition': definition,
            'items': selected,
        })
    return out


def _fetch_bbh_families(
    *,
    max_train: int,
    max_held: int,
    items_per_family: int,
    min_unique_targets: int,
    seed: int,
) -> list[dict[str, Any]]:
    """Fetch hard algorithmic/symbolic multi-item prompt families from ``Joschka/big_bench_hard``."""
    from huggingface_hub import HfApi, hf_hub_download
    import pyarrow.parquet as pq

    api = HfApi()
    info = api.dataset_info('Joschka/big_bench_hard')
    pq_files = sorted(
        s.rfilename for s in (info.siblings or [])
        if s.rfilename.endswith('.parquet') and '/' in s.rfilename
    )
    pq_files.sort(key=lambda f: _stable_hash(f'{seed}:bbh:{f}'))

    out: list[dict[str, Any]] = []
    n_train = 0
    n_held = 0
    for rfile in pq_files:
        if n_train >= max_train and n_held >= max_held:
            break
        task_name = rfile.split('/', 1)[0]
        want_held = (int(_stable_hash(f'{seed}:bbh-role:{task_name}')[:8], 16) % 4 == 0)
        if want_held and n_held >= max_held:
            want_held = False
        if not want_held and n_train >= max_train:
            if n_held < max_held:
                want_held = True
            else:
                break
        try:
            local_path = hf_hub_download('Joschka/big_bench_hard', rfile, repo_type='dataset')
            tbl = pq.read_table(local_path)
        except Exception:
            continue
        if 'question' not in tbl.column_names or 'target' not in tbl.column_names:
            continue
        q_col = tbl['question']
        t_col = tbl['target']
        raw_pairs = [
            (str(q_col[i].as_py() or '').strip(), str(t_col[i].as_py() or '').strip())
            for i in range(tbl.num_rows)
        ]
        selected = select_diverse_family_items(
            raw_pairs,
            max_items=items_per_family,
            min_unique_targets=min_unique_targets,
            seed=seed,
            family_salt=task_name,
        )
        if not selected:
            continue
        definition = BBH_TASK_PROMPTS.get(
            task_name,
            f'Solve the "{task_name.replace("_", " ")}" reasoning problem and return only the exact final answer.',
        )
        role = 'held' if want_held else 'meta-train'
        if role == 'held':
            n_held += 1
        else:
            n_train += 1
        out.append({
            'family_id': f'bbh_{_slug(task_name)}',
            'role': role,
            'source': f'Joschka/big_bench_hard:{rfile}',
            'definition': definition,
            'items': selected,
        })
    return out


def _fetch_spider_db_grouped_families(
    *,
    max_train: int,
    max_held: int,
    items_per_family: int,
    min_unique_targets: int,
    seed: int,
) -> list[dict[str, Any]]:
    """Inverse grouped-task lambdas from ``xlangai/spider``: each DB schema groups dozens of distinct SQL tasks."""
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    out: list[dict[str, Any]] = []
    for role, rfile, limit in (
        ('meta-train', 'spider/train-00000-of-00001.parquet', max_train),
        ('held', 'spider/validation-00000-of-00001.parquet', max_held),
    ):
        if limit <= 0:
            continue
        try:
            local_path = hf_hub_download('xlangai/spider', rfile, repo_type='dataset')
            tbl = pq.read_table(local_path)
        except Exception:
            continue
        by_db: dict[str, list[tuple[str, str]]] = {}
        dbs = tbl['db_id'].to_pylist()
        qs = tbl['question'].to_pylist()
        sqls = tbl['query'].to_pylist()
        for db, q, sql in zip(dbs, qs, sqls):
            if db and q and sql:
                by_db.setdefault(str(db), []).append((str(q).strip(), str(sql).strip()))
        ordered_dbs = sorted(by_db.keys(), key=lambda d: _stable_hash(f'{seed}:spider:{role}:{d}'))
        collected = 0
        for db in ordered_dbs:
            if collected >= limit:
                break
            selected = select_diverse_family_items(
                by_db[db],
                max_items=items_per_family,
                min_unique_targets=min_unique_targets,
                seed=seed,
                family_salt=f'spider:{db}',
            )
            if not selected:
                continue
            out.append({
                'family_id': f'spider_db_{_slug(db)}',
                'role': role,
                'source': f'xlangai/spider:{rfile}:{db}',
                'definition': (
                    f'You are the SQL analytics lambda for database "{db}". '
                    'Given any natural-language analytical question over this database, return only the exact valid SQL query.'
                ),
                'items': selected,
            })
            collected += 1
    return out


def group_individual_tasks_into_composite_lambdas(
    single_task_families: Sequence[Mapping[str, Any]],
    *,
    tasks_per_lambda: int = 5,
    items_per_subtask: int = 6,
    seed: int = 0,
) -> list[dict[str, Any]]:
    """INVERSE grouping: pack several distinct individual task prompts into ONE composite NatLang lambda.

    Groups tasks sharing the same role (``meta-train`` or ``held``) and capability cluster (inferred from
    task-name keywords: qa, extraction, classification, generation, translation, summarization, reasoning,
    entailment, rewriting, code/math) so ONE NatLang lambda ``dispatch_<cluster>_<idx>(taskSpec, input)``
    handles ``tasks_per_lambda`` distinct sub-tasks. Items are interleaved by sub-task so support items cover
    a few sub-tasks while query items test generalization across ALL sub-tasks in that composite lambda!
    """
    cluster_rules = (
        ('qa_generation', ('question_generation', 'qg', 'ask_question')),
        ('question_answering', ('question_answering', 'answer_generation', 'qa', 'quoref', 'squad', 'drop', 'boolq')),
        ('classification', ('classification', 'sentiment', 'toxicity', 'stance', 'intent', 'detect', 'identify')),
        ('entailment_nli', ('nli', 'entailment', 'contradiction', 'verification', 'fact_check', 'premise')),
        ('extraction', ('extraction', 'ner', 'entity', 'span', 'keyword', 'keyphrase', 'slot')),
        ('rewriting_paraphrase', ('paraphrase', 'rewrite', 'style', 'grammar', 'correction', 'simplify', 'edit')),
        ('summarization_title', ('summarization', 'summary', 'title', 'headline', 'abstract')),
        ('coreference_dialogue', ('coref', 'dialogue', 'conversation', 'chat', 'response', 'reply', 'winogrande')),
        ('symbolic_math_code', ('math', 'arithmetic', 'code', 'program', 'sql', 'logic', 'sort', 'count', 'date', 'dyck')),
    )

    def _cluster_of(fid: str, definition: str) -> str:
        hay = f'{fid} {definition[:200]}'.lower()
        for cname, kws in cluster_rules:
            if any(kw in hay for kw in kws):
                return cname
        return 'general_nl_ops'

    buckets: dict[tuple[str, str], list[Mapping[str, Any]]] = {}
    for fam in single_task_families:
        role = str(fam['role'])
        cname = _cluster_of(str(fam['family_id']), str(fam['definition']))
        buckets.setdefault((role, cname), []).append(fam)

    grouped: list[dict[str, Any]] = []
    for (role, cname), members in sorted(buckets.items()):
        ordered = sorted(members, key=lambda m: _stable_hash(f'{seed}:inv:{cname}:{m["family_id"]}'))
        # Chunk into composite lambdas of size `tasks_per_lambda` (allow tail >= 3).
        chunks = [ordered[i:i + tasks_per_lambda] for i in range(0, len(ordered), tasks_per_lambda)]
        for c_idx, chunk in enumerate(chunks):
            if len(chunk) < 3:
                continue
            subtask_names = [str(m['family_id']) for m in chunk]
            # Order sub-tasks so support worlds (first `support_worlds` items) come from the first sub-tasks
            # and query/dev worlds come from the REMAINING distinct sub-tasks (cross-subtask generalization!).
            composite_items: list[tuple[str, str]] = []
            for m in chunk:
                sub_def = str(m['definition']).strip()[:320]
                for inp, tgt in list(m['items'])[:items_per_subtask]:
                    packed_input = f'[Subtask: {m["family_id"]}]\nSubtask Rule: {sub_def}\nInput: {inp}'
                    composite_items.append((packed_input, tgt))
            grouped.append({
                'family_id': f'composite_{cname}_{role[:2]}_{c_idx:02d}',
                'role': role,
                'source': f'composite:{cname}:' + ','.join(subtask_names),
                'definition': (
                    f'You are a composite multi-task NatLang module for "{cname.replace("_", " ")}" '
                    f'handling {len(chunk)} distinct sub-tasks ({", ".join(subtask_names[:5])}). '
                    'Read the [Subtask] rule and Input in Arguments and return only the exact target output.'
                ),
                'items': composite_items,
            })
    return grouped


def cmd_build(args: argparse.Namespace) -> dict[str, Any]:
    from transformers import AutoTokenizer
    from natlang_neuralese.data.text_corpus import tokenizer_fingerprint as compute_tok_fp

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    tok_src = args.base or args.checkpoint
    tokenizer = AutoTokenizer.from_pretrained(tok_src, local_files_only=True)
    # Match engine.model_config['tokenizer_fingerprint'] cleanly when checkpoint is supplied.
    tok_fp = None
    if args.checkpoint and Path(args.checkpoint).is_file():
        import torch
        ckpt = torch.load(str(args.checkpoint), map_location='cpu', weights_only=False)
        if isinstance(ckpt, Mapping):
            mc = ckpt.get('model_config') or {}
            tok_fp = mc.get('tokenizer_fingerprint') or ckpt.get('tokenizer_fingerprint')
    if not tok_fp:
        tok_fp = compute_tok_fp(tokenizer)

    need_min_items = max(
        int(args.min_unique_targets),
        int(args.support_worlds) + int(args.query_worlds),
        int(args.support_worlds) + int(args.dev_worlds) + int(args.confirm_worlds),
    )
    items_per_family = max(int(args.items_per_family), need_min_items + 6)

    families_raw: list[dict[str, Any]] = []
    sources = {s.strip().lower() for s in args.sources.split(',') if s.strip()}
    if 'super-ni' in sources or 'all' in sources:
        print(f'[build] Fetching Super-NaturalInstructions (target train={args.ni_train}, held={args.ni_held})...', flush=True)
        families_raw.extend(_fetch_super_ni_families(
            max_train=args.ni_train,
            max_held=args.ni_held,
            items_per_family=items_per_family,
            min_unique_targets=need_min_items,
            seed=args.seed,
        ))
    if 'bigbench' in sources or 'all' in sources:
        print(f'[build] Fetching BIG-Bench (target train={args.bb_train}, held={args.bb_held})...', flush=True)
        families_raw.extend(_fetch_bigbench_families(
            max_train=args.bb_train,
            max_held=args.bb_held,
            items_per_family=items_per_family,
            min_unique_targets=need_min_items,
            seed=args.seed,
        ))
    if 'bbh' in sources or 'all' in sources:
        print(f'[build] Fetching BIG-Bench Hard (target train={args.bbh_train}, held={args.bbh_held})...', flush=True)
        families_raw.extend(_fetch_bbh_families(
            max_train=args.bbh_train,
            max_held=args.bbh_held,
            items_per_family=items_per_family,
            min_unique_targets=need_min_items,
            seed=args.seed,
        ))
    if 'spider' in sources or 'all' in sources:
        print(f'[build] Fetching Spider DB-grouped inverse lambdas (target train={args.spider_train}, held={args.spider_held})...', flush=True)
        families_raw.extend(_fetch_spider_db_grouped_families(
            max_train=args.spider_train,
            max_held=args.spider_held,
            items_per_family=items_per_family,
            min_unique_targets=need_min_items,
            seed=args.seed,
        ))
    if 'ni-grouped' in sources or 'all' in sources:
        ni_base = [f for f in families_raw if str(f.get('family_id', '')).startswith('ni_')]
        if not ni_base:
            ni_base = _fetch_super_ni_families(
                max_train=max(args.ni_train, 40),
                max_held=max(args.ni_held, 12),
                items_per_family=max(8, args.items_per_subtask + 2),
                min_unique_targets=max(6, args.items_per_subtask),
                seed=args.seed,
            )
        composites = group_individual_tasks_into_composite_lambdas(
            ni_base,
            tasks_per_lambda=args.tasks_per_lambda,
            items_per_subtask=args.items_per_subtask,
            seed=args.seed,
        )
        print(f'[build] Composed {len(composites)} inverse multi-task NatLang lambdas from {len(ni_base)} Super-NI tasks.', flush=True)
        families_raw.extend(composites)

    family_rows: dict[str, tuple[str, list[dict[str, Any]]]] = {}
    catalog: list[dict[str, Any]] = []
    for fam in families_raw:
        fid = fam['family_id']
        if fid in family_rows:
            continue
        rows: list[dict[str, Any]] = []
        for idx, (inp, tgt) in enumerate(fam['items']):
            row = build_output_only_graph_row(
                tokenizer=tokenizer,
                tokenizer_fingerprint=str(tok_fp),
                family_id=fid,
                world_id=f'item_{idx:04d}',
                prompt_definition=fam['definition'],
                argument_input=inp,
                target_output=tgt,
                source_name=fam['source'],
                max_tokens=args.max_tokens,
            )
            if row is not None:
                rows.append(row)
        if rows:
            family_rows[fid] = (fam['role'], rows)
            catalog.append({
                'family_id': fid,
                'role': fam['role'],
                'source': fam['source'],
                'items': len(rows),
                'definition_preview': fam['definition'][:180],
            })

    pool = assemble_asymmetric_meta_pool(
        family_rows,
        support_worlds=args.support_worlds,
        query_worlds=args.query_worlds,
        dev_worlds=args.dev_worlds,
        confirm_worlds=args.confirm_worlds,
        seed=args.seed,
    )
    receipt = MB.write_pool(pool, out_dir)
    kept_ids = set(pool['families'].keys())
    summary = {
        'schema': MULTI_ITEM_SUMMARY_SCHEMA,
        'out_dir': str(out_dir),
        'tokenizer_fingerprint': str(tok_fp),
        'support_worlds': int(args.support_worlds),
        'query_worlds': int(args.query_worlds),
        'dev_worlds': int(args.dev_worlds),
        'confirm_worlds': int(args.confirm_worlds),
        'query_to_support_ratio': round(args.query_worlds / max(1, args.support_worlds), 2),
        'receipt': receipt,
        'families_catalog': [c for c in catalog if c['family_id'] in kept_ids],
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(json.dumps({
        'ok': True,
        'out_dir': str(out_dir),
        'meta_train_families': receipt['meta-train'],
        'held_families': receipt['held'],
        'total_rows': receipt['rows'],
        'support_worlds': args.support_worlds,
        'query_worlds': args.query_worlds,
    }, indent=2), flush=True)
    return summary


def cmd_train(args: argparse.Namespace) -> dict[str, Any]:
    """Train BankMetaLearner on a curated multi-item pool with few-support / many-query episodes."""
    import torch
    from natlang_neuralese.common.cuda_context import prepare_gpu
    from natlang_neuralese.serve import load_native_engine
    from natlang_neuralese.tune.build import fit_store_context

    pool_dir = Path(args.pool).resolve()
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    scratch_dir = Path(args.store_scratch).resolve() if args.store_scratch else (out_dir / 'store_scratch')
    scratch_dir.mkdir(parents=True, exist_ok=True)

    pool = MB.read_pool(pool_dir)
    n_train = sum(1 for f in pool['families'].values() if f['role'] == 'meta-train')
    n_held = sum(1 for f in pool['families'].values() if f['role'] == 'held')
    if n_train < args.meta_batch:
        raise SystemExit(f'Need >= {args.meta_batch} meta-train families, found {n_train}')

    recipe = MB.MetaRecipe(
        rank=args.rank,
        components=min(args.components, n_train),
        component_rank=args.component_rank,
        variance=args.variance,
        init_families=min(args.init_families, n_train),
        init=args.init,
        layer_groups=args.layer_groups,
        inner_steps=args.inner_steps,
        inner_lr=args.inner_lr,
        inner_grad_clip=args.inner_grad_clip,
        inner_prox_lambda=args.inner_prox_lambda,
        log_step_min=args.log_step_min,
        log_step_max=args.log_step_max,
        outer_grad_clip=args.outer_grad_clip,
        residual_rank=args.residual_rank,
        residual_lr=args.residual_lr,
        outer_lr_bank=args.outer_lr_bank,
        outer_lr_basis=args.outer_lr_basis,
        outer_lr_meta=args.outer_lr_meta,
        aux_weight=args.aux_weight,
        aux_families=min(args.aux_families, n_train),
        meta_batch=args.meta_batch,
        support_worlds=args.support_worlds,
        query_worlds=args.query_worlds,
        lora_rank=args.lora_rank,
        lora_lr=args.lora_lr,
        reference_passes=[args.inner_steps],
        target_pattern=args.target_pattern,
        seed=args.seed,
    )

    prepare_gpu(args.device)
    with fit_store_context({'device': args.device, 'store_scratch': str(scratch_dir)}) as store:
        engine = load_native_engine(
            str(args.checkpoint),
            base=args.base,
            device=args.device,
            dtype=getattr(torch, args.dtype),
            store=store,
            training_state=False,
        )
        parent_sha = engine.native_identity['checkpoint_sha256']
        names = MB.select_targets(engine, recipe)
        fits = None
        if recipe.init == 'pca':
            print(f'[meta-train] Fitting/loading {recipe.init_families} meta-train family LoRAs (support_worlds={recipe.support_worlds}, inner_steps={recipe.inner_steps})...', flush=True)
            fits = MB.family_lora_fits(
                engine,
                pool,
                recipe,
                names,
                out_dir / 'lora_fits',
                log=lambda fam, info: print(json.dumps({'event': 'lora_fit', 'family': fam, **info}), flush=True),
            )
        learner = MB.BankMetaLearner(
            engine,
            pool,
            recipe,
            out_dir / 'learner',
            parent_sha256=parent_sha,
            fits=fits,
        )
        metrics_path = out_dir / 'meta_train_metrics.jsonl'
        print(json.dumps({
            'event': 'start',
            'step': learner.state['step'],
            'meta_train_families': n_train,
            'held_families': n_held,
            'support_worlds': recipe.support_worlds,
            'query_worlds': recipe.query_worlds,
            'targets': learner.state['targets'],
            'components': learner.state['components'],
            'spectrum': learner.state.get('spectrum'),
        }), flush=True)

        eval_arms = ('parent', 'meta', 'meta_residual', 'initial', 'lora') if recipe.residual_rank else ('parent', 'meta', 'initial', 'lora')
        if learner.state['step'] == 0 and n_held > 0 and args.eval_initial:
            ev0 = learner.evaluate('dev', arms=eval_arms)
            learner.save()
            rec0 = {'event': 'eval', 'step': 0, 'mean': ev0.get('mean'), 'gain_over_parent': ev0.get('gain_over_parent'), 'meta_wins': ev0.get('meta_wins')}
            with metrics_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(rec0) + '\n')
            print(json.dumps(rec0), flush=True)

        while learner.state['step'] < args.outer_steps:
            entry = learner.step()
            learner.save()
            step_rec = {
                'event': 'outer_step',
                'step': entry['step'],
                'seconds': entry['seconds'],
                'query_losses': [round(r['query_fitted'], 5) for r in entry['families']],
                'support_starts': [round(r['support_start'], 5) for r in entry['families']],
                'support_fitted': [round(r['support_fitted'], 5) for r in entry['families']],
                'grad_norm': {k: round(v, 5) for k, v in entry['grad_norm'].items()},
                'update_norm': round(entry['update_norm'], 6),
                'skipped_nonfinite': entry.get('skipped_nonfinite', False),
                'step_size_mean': round(entry['step_size_mean'], 6),
                'regression_unexplained': round(entry['regression_unexplained'], 5) if entry.get('regression_unexplained') is not None else None,
            }
            with metrics_path.open('a', encoding='utf-8') as fh:
                fh.write(json.dumps(step_rec) + '\n')
            print(json.dumps(step_rec), flush=True)

            if n_held > 0 and args.eval_every > 0 and (learner.state['step'] % args.eval_every == 0 or learner.state['step'] == args.outer_steps):
                ev = learner.evaluate('dev', arms=eval_arms)
                promo = MB.promotion(ev, min_families=min(args.min_held_families, n_held))
                learner.save()
                ev_rec = {
                    'event': 'eval',
                    'step': learner.state['step'],
                    'mean': ev.get('mean'),
                    'gain_over_parent': ev.get('gain_over_parent'),
                    'meta_wins': ev.get('meta_wins'),
                    'promotion': promo,
                }
                with metrics_path.open('a', encoding='utf-8') as fh:
                    fh.write(json.dumps(ev_rec) + '\n')
                print(json.dumps(ev_rec), flush=True)
                if promo['met']:
                    manifest = learner.publish()
                    learner.promote(manifest)
                    learner.save()
                    print(json.dumps({'event': 'promoted', 'step': learner.state['step'], 'snapshot': manifest['snapshot']}), flush=True)

        final_manifest = learner.publish()
        learner.save()
        summary = {
            'ok': True,
            'step': learner.state['step'],
            'snapshot': final_manifest['snapshot'],
            'manifest_path': str(out_dir / 'learner' / 'bank-manifest.json'),
            'metrics_path': str(metrics_path),
        }
        (out_dir / 'train_summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
        print(json.dumps(summary, indent=2), flush=True)
        return summary


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='command', required=True)

    pb = sub.add_parser('build', help='Curate a few-support / many-query multi-item prompt pool from public HF datasets')
    pb.add_argument('--out', required=True)
    pb.add_argument('--checkpoint', required=True)
    pb.add_argument('--base', default=None)
    pb.add_argument('--sources', default='super-ni,bigbench,bbh,spider,ni-grouped', help='Comma-separated: super-ni,bigbench,bbh,spider,ni-grouped,all')
    pb.add_argument('--ni-train', type=int, default=64)
    pb.add_argument('--ni-held', type=int, default=16)
    pb.add_argument('--bb-train', type=int, default=20)
    pb.add_argument('--bb-held', type=int, default=6)
    pb.add_argument('--bbh-train', type=int, default=12)
    pb.add_argument('--bbh-held', type=int, default=4)
    pb.add_argument('--spider-train', type=int, default=24)
    pb.add_argument('--spider-held', type=int, default=6)
    pb.add_argument('--tasks-per-lambda', type=int, default=5)
    pb.add_argument('--items-per-subtask', type=int, default=7)
    pb.add_argument('--items-per-family', type=int, default=32)
    pb.add_argument('--min-unique-targets', type=int, default=20)
    pb.add_argument('--support-worlds', type=int, default=3, help='Few support items fed into inner adaptation')
    pb.add_argument('--query-worlds', type=int, default=12, help='Many query items generating outer meta-loss')
    pb.add_argument('--dev-worlds', type=int, default=12)
    pb.add_argument('--confirm-worlds', type=int, default=8)
    pb.add_argument('--max-tokens', type=int, default=1024)
    pb.add_argument('--seed', type=int, default=42)

    pt = sub.add_parser('train', help='Train BankMetaLearner with few-support / many-query episodes')
    pt.add_argument('--pool', required=True)
    pt.add_argument('--out', required=True)
    pt.add_argument('--checkpoint', required=True)
    pt.add_argument('--base', default=None)
    pt.add_argument('--store-scratch', default=None)
    pt.add_argument('--device', default='cuda')
    pt.add_argument('--dtype', default='bfloat16')
    pt.add_argument('--outer-steps', type=int, default=60)
    pt.add_argument('--eval-every', type=int, default=15)
    pt.add_argument('--eval-initial', action='store_true')
    pt.add_argument('--min-held-families', type=int, default=6)
    pt.add_argument('--support-worlds', type=int, default=3)
    pt.add_argument('--query-worlds', type=int, default=12)
    pt.add_argument('--meta-batch', type=int, default=2)
    pt.add_argument('--rank', type=int, default=16)
    pt.add_argument('--components', type=int, default=32)
    pt.add_argument('--component-rank', type=int, default=8)
    pt.add_argument('--variance', type=float, default=0.9)
    pt.add_argument('--init-families', type=int, default=24)
    pt.add_argument('--init', choices=('pca', 'random'), default='pca')
    pt.add_argument('--layer-groups', type=int, default=4)
    pt.add_argument('--inner-steps', type=int, default=8)
    pt.add_argument('--inner-lr', type=float, default=0.05)
    pt.add_argument('--inner-grad-clip', type=float, default=1.0)
    pt.add_argument('--inner-prox-lambda', type=float, default=0.01)
    pt.add_argument('--log-step-min', type=float, default=-10.0)
    pt.add_argument('--log-step-max', type=float, default=0.0)
    pt.add_argument('--outer-grad-clip', type=float, default=1.0)
    pt.add_argument('--residual-rank', type=int, default=2)
    pt.add_argument('--residual-lr', type=float, default=1e-2)
    pt.add_argument('--outer-lr-bank', type=float, default=1e-2)
    pt.add_argument('--outer-lr-basis', type=float, default=1e-4)
    pt.add_argument('--outer-lr-meta', type=float, default=1e-2)
    pt.add_argument('--aux-weight', type=float, default=1.0)
    pt.add_argument('--aux-families', type=int, default=8)
    pt.add_argument('--lora-rank', type=int, default=8)
    pt.add_argument('--lora-lr', type=float, default=1e-3)
    pt.add_argument('--target-pattern', default='self_attn|conv.in_proj|conv.out_proj')
    pt.add_argument('--seed', type=int, default=42)
    return p


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == 'build':
        cmd_build(args)
    else:
        cmd_train(args)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
