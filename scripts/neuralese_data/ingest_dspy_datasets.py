#!/usr/bin/env python3
"""Ingest canonical DSPy datasets from Hugging Face into NatLang Evolve tasks & Multi-Item Meta-Learning pools.

DSPy (BootstrapFewShot, MIPROv2, GEPA, BetterTogether) is benchmarked on diverse, verifiable
single- and multi-step reasoning datasets with crisp input/output signatures:
  1. HotpotQA (`hotpotqa/hotpot_qa`, distractor)  -> multi-hop grounded QA (`knowledge-operations`)
  2. GSM8K (`openai/gsm8k`, main)                 -> multi-step quantitative math (`data-analytics`)
  3. Banking77 (`PolyAI/banking77`)               -> 77-way enterprise intent routing (`knowledge-operations`)
  4. DROP (`ucinlp/drop`)                         -> discrete passage + arithmetic QA (`data-analytics`)

For every ingested dataset, this script writes BOTH:
  - Fail-closed NatLang Evolve task packs (`evolve_tasks_train.json`, `evolve_tasks_held.json`)
    with isolated workspace files and exact deterministic Python verifiers (`verify.py`), ready
    for `natlang evolve run` AND `tinker_rl_loop.py --evolve-tasks`.
  - Asymmetric few-support / many-query multi-item meta-learning episodes
    (`meta_pool_train.jsonl`, `meta_pool_held.jsonl`, default 3 support -> 12 query items per
    episode) compatible with `BankMetaLearner` and `CompiledSiteHead` FO-MAML!
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import string
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence


def normalize_answer_text(text: str) -> str:
    """Standard SQuAD/HotpotQA/DROP text normalizer (lowercase, strip articles/punctuation/whitespace)."""
    s = str(text or '').strip().lower()
    s = ''.join(ch for ch in s if ch not in string.punctuation)
    s = re.sub(r'\b(a|an|the)\b', ' ', s)
    return ' '.join(s.split())


def token_f1(pred: str, gold: str) -> float:
    p_toks = normalize_answer_text(pred).split()
    g_toks = normalize_answer_text(gold).split()
    if not p_toks and not g_toks:
        return 1.0
    if not p_toks or not g_toks:
        return 0.0
    counts: dict[str, int] = {}
    for t in g_toks:
        counts[t] = counts.get(t, 0) + 1
    common = 0
    for t in p_toks:
        if counts.get(t, 0) > 0:
            common += 1
            counts[t] -= 1
    if common == 0:
        return 0.0
    prec = common / len(p_toks)
    rec = common / len(g_toks)
    return 2.0 * prec * rec / (prec + rec)


def parse_gsm8k_final_number(raw: str) -> str | None:
    """Extract canonical numeric answer from GSM8K `#### <num>` or final numeric token."""
    s = str(raw or '').strip()
    m = re.search(r'####\s*([-+]?[0-9][0-9,]*(?:\.[0-9]+)?)', s)
    if m:
        return m.group(1).replace(',', '').strip()
    nums = re.findall(r'[-+]?[0-9][0-9,]*(?:\.[0-9]+)?', s)
    return nums[-1].replace(',', '').strip() if nums else None


def extract_drop_answers(row: Mapping[str, Any]) -> list[str]:
    spans = row.get('answers_spans') or {}
    raw_spans = spans.get('spans') if isinstance(spans, Mapping) else None
    out: list[str] = []
    if isinstance(raw_spans, list):
        for sp in raw_spans:
            s = str(sp or '').strip()
            if s and s not in out:
                out.append(s)
    return out


VERIFIER_TEMPLATE = '''#!/usr/bin/env python3
import json, math, re, string, sys
from pathlib import Path

spec = json.loads(Path(__file__).with_name("expected.json").read_text(encoding="utf-8"))
ans_path = Path("answer.txt")
if not ans_path.is_file():
    print("FAIL: answer.txt not found")
    sys.exit(1)
pred = ans_path.read_text(encoding="utf-8").strip()
if not pred:
    print("FAIL: answer.txt is empty")
    sys.exit(1)

def norm(s):
    s = str(s or "").strip().lower()
    s = "".join(ch for ch in s if ch not in string.punctuation)
    s = re.sub(r"\\b(a|an|the)\\b", " ", s)
    return " ".join(s.split())

def f1(a, b):
    at, bt = norm(a).split(), norm(b).split()
    if not at and not bt:
        return 1.0
    if not at or not bt:
        return 0.0
    c = {}
    for t in bt:
        c[t] = c.get(t, 0) + 1
    hit = 0
    for t in at:
        if c.get(t, 0) > 0:
            hit += 1
            c[t] -= 1
    if hit == 0:
        return 0.0
    p, r = hit / len(at), hit / len(bt)
    return 2 * p * r / (p + r)

mode = spec["mode"]
golds = spec["answers"]
if mode == "numeric":
    nums = re.findall(r"[-+]?[0-9][0-9,]*(?:\\.[0-9]+)?", pred)
    if not nums:
        print(f"FAIL: no numeric answer found in {pred!r}")
        sys.exit(1)
    p_val = float(nums[-1].replace(",", ""))
    g_val = float(str(golds[0]).replace(",", ""))
    if math.isclose(p_val, g_val, rel_tol=1e-4, abs_tol=1e-4):
        print(f"PASS: numeric exact match ({p_val})")
        sys.exit(0)
    print(f"FAIL: expected {g_val}, got {p_val}")
    sys.exit(1)
elif mode == "exact_label":
    p_n = norm(pred)
    for g in golds:
        if p_n == norm(g):
            print(f"PASS: exact label match ({g})")
            sys.exit(0)
    print(f"FAIL: expected one of {golds!r}, got {pred!r}")
    sys.exit(1)
else:
    best = max((f1(pred, g) for g in golds), default=0.0)
    exact = any(norm(pred) == norm(g) for g in golds)
    if exact or best >= 0.80:
        print(f"PASS: f1={best:.3f} exact={exact}")
        sys.exit(0)
    print(f"FAIL: f1={best:.3f} pred={pred!r} expected={golds!r}")
    sys.exit(1)
'''


def _materialize_evolve_task(
    *,
    workspaces_root: Path,
    verifiers_root: Path,
    task_id: str,
    domain: str,
    task_family: str,
    source_group: str,
    split: str,
    prompt: str,
    workspace_files: Mapping[str, str],
    verify_mode: str,
    answers: Sequence[str],
    python_bin: str = 'python3',
) -> dict[str, Any]:
    ws_dir = workspaces_root / task_id
    vf_dir = verifiers_root / task_id
    ws_dir.mkdir(parents=True, exist_ok=True)
    vf_dir.mkdir(parents=True, exist_ok=True)

    for rel, content in workspace_files.items():
        fp = ws_dir / rel
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(content, encoding='utf-8')

    (vf_dir / 'expected.json').write_text(
        json.dumps({'mode': verify_mode, 'answers': list(answers)}, indent=2) + '\n',
        encoding='utf-8',
    )
    verify_py = vf_dir / 'verify.py'
    verify_py.write_text(VERIFIER_TEMPLATE, encoding='utf-8')

    return {
        'id': task_id,
        'domain': domain,
        'taskFamily': task_family,
        'sourceGroup': source_group,
        'split': split,
        'difficulty': 'medium',
        'sandbox': 'git',
        'sourceDir': str(ws_dir.resolve()),
        'verifierDir': str(vf_dir.resolve()),
        'verifierCommand': f'{python_bin} {verify_py.resolve()}',
        'prompt': prompt,
    }


def _pack_meta_episodes(
    *,
    family: str,
    instruction: str,
    items: Sequence[tuple[str, str]],
    support_worlds: int,
    query_worlds: int,
    split: str,
    max_episodes: int,
) -> list[dict[str, Any]]:
    """Pack diverse `(input_text, target_text)` items into few-support / many-query meta episodes."""
    per_ep = support_worlds + query_worlds
    if len(items) < per_ep:
        return []
    episodes: list[dict[str, Any]] = []
    idx = 0
    ep_num = 0
    while idx + per_ep <= len(items) and ep_num < max_episodes:
        chunk = items[idx:idx + per_ep]
        idx += per_ep
        targets = [normalize_answer_text(t) for _, t in chunk]
        # Anti-memorization filter: require genuine target diversity across items in the episode.
        if len(set(targets)) < max(3, per_ep // 3):
            continue
        support = [{'input': inp, 'output': out} for inp, out in chunk[:support_worlds]]
        query = [{'input': inp, 'output': out} for inp, out in chunk[support_worlds:]]
        ep_hash = hashlib.sha256(f'{family}|{split}|{ep_num}|{chunk[0][0][:80]}'.encode('utf-8')).hexdigest()[:12]
        episodes.append({
            'episode_id': f'dspy_{family}_{split}_{ep_hash}',
            'family': f'dspy_{family}',
            'split': split,
            'instruction': instruction,
            'support': support,
            'query': query,
            'support_count': len(support),
            'query_count': len(query),
        })
        ep_num += 1
    return episodes


def ingest_from_rows(
    *,
    dataset_name: str,
    train_rows: Sequence[Mapping[str, Any]],
    held_rows: Sequence[Mapping[str, Any]],
    out_dir: Path,
    max_train_evolve: int = 80,
    max_held_evolve: int = 20,
    support_worlds: int = 3,
    query_worlds: int = 12,
    max_meta_episodes_train: int = 24,
    max_meta_episodes_held: int = 6,
    seed: int = 42,
    python_bin: str = 'python3',
    label_names: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Convert raw DSPy dataset rows (HF or synthetic test fixtures) into Evolve tasks & meta episodes."""
    rng = random.Random(seed)
    ws_root = out_dir / 'workspaces'
    vf_root = out_dir / 'verifiers'
    evolve_train: list[dict[str, Any]] = []
    evolve_held: list[dict[str, Any]] = []
    meta_train_items: list[tuple[str, str]] = []
    meta_held_items: list[tuple[str, str]] = []

    if dataset_name == 'hotpotqa':
        domain = 'knowledge-operations'
        instruction = (
            'Answer the multi-hop factual question strictly from the provided Wikipedia passages. '
            'Return only the concise exact answer string.'
        )
        verify_mode = 'qa_f1'

        def extract(row: Mapping[str, Any]):
            q = str(row.get('question') or '').strip()
            ans = str(row.get('answer') or '').strip()
            ctx = row.get('context') or {}
            titles = ctx.get('title') if isinstance(ctx, Mapping) else []
            sents = ctx.get('sentences') if isinstance(ctx, Mapping) else []
            passages = []
            for t, ss in zip(titles or [], sents or []):
                text = ' '.join(str(x).strip() for x in (ss or []) if str(x).strip())
                if text:
                    passages.append({'title': str(t), 'text': text})
            if not q or not ans or not passages:
                return None
            ws_files = {
                'question.txt': q + '\n',
                'passages.json': json.dumps(passages, indent=2, ensure_ascii=False) + '\n',
            }
            prompt = (
                f'Multi-hop grounded QA task (HotpotQA): Read `question.txt` and `passages.json` in the workspace, '
                f'synthesize the evidence across the relevant passages, and write ONLY the exact concise answer '
                f'(no extra prose) to `answer.txt`.\n\nQuestion: {q}'
            )
            meta_inp = f'Question: {q}\nPassages:\n' + '\n'.join(
                f"- {p['title']}: {p['text'][:360]}" for p in passages[:4]
            )
            return ws_files, prompt, [ans], meta_inp, ans

    elif dataset_name == 'gsm8k':
        domain = 'data-analytics'
        instruction = (
            'Solve the multi-step quantitative math word problem carefully and output the exact final numerical answer.'
        )
        verify_mode = 'numeric'

        def extract(row: Mapping[str, Any]):
            q = str(row.get('question') or '').strip()
            num = parse_gsm8k_final_number(str(row.get('answer') or ''))
            if not q or not num:
                return None
            ws_files = {'problem.txt': q + '\n'}
            prompt = (
                f'Quantitative reasoning task (GSM8K): Read `problem.txt`, verify all arithmetic deterministically '
                f'(e.g. via Python/JS calculation), and write ONLY the final numeric answer to `answer.txt`.\n\nProblem: {q}'
            )
            return ws_files, prompt, [num], q, num

    elif dataset_name == 'banking77':
        domain = 'knowledge-operations'
        labels = list(label_names or [])
        instruction = (
            'Classify the customer banking support query into the exact canonical Banking77 intent label.'
        )
        verify_mode = 'exact_label'

        def extract(row: Mapping[str, Any]):
            text = str(row.get('text') or '').strip()
            raw_lbl = row.get('label')
            if isinstance(raw_lbl, int) and 0 <= raw_lbl < len(labels):
                lbl = labels[raw_lbl]
            else:
                lbl = str(raw_lbl or '').strip()
            if not text or not lbl:
                return None
            ws_files = {
                'utterance.txt': text + '\n',
                'labels.json': json.dumps(labels if labels else [lbl], indent=2) + '\n',
            }
            prompt = (
                f'Enterprise intent routing task (Banking77): Read `utterance.txt` and the canonical label list in '
                f'`labels.json`, classify the user query into the single best canonical label, and write ONLY that '
                f'exact label string to `answer.txt`.\n\nQuery: {text}'
            )
            return ws_files, prompt, [lbl], text, lbl

    elif dataset_name == 'drop':
        domain = 'data-analytics'
        instruction = (
            'Perform discrete reasoning (counting, sorting, arithmetic, or span extraction) over the passage '
            'and return only the exact concise answer.'
        )
        verify_mode = 'qa_f1'

        def extract(row: Mapping[str, Any]):
            passage = str(row.get('passage') or '').strip()
            q = str(row.get('question') or '').strip()
            answers = extract_drop_answers(row)
            if not passage or not q or not answers:
                return None
            ws_files = {'passage.txt': passage + '\n', 'question.txt': q + '\n'}
            prompt = (
                f'Discrete passage reasoning task (DROP): Read `passage.txt` and `question.txt`, perform any '
                f'required counting/sorting/arithmetic deterministically, and write ONLY the exact concise answer '
                f'to `answer.txt`.\n\nQuestion: {q}'
            )
            meta_inp = f'Passage: {passage[:900]}\nQuestion: {q}'
            return ws_files, prompt, answers, meta_inp, answers[0]
    else:
        raise ValueError(f'Unsupported DSPy dataset: {dataset_name}')

    for split_name, rows, max_ev, ev_out, meta_items in (
        ('train', list(train_rows), max_train_evolve, evolve_train, meta_train_items),
        ('held_eval', list(held_rows), max_held_evolve, evolve_held, meta_held_items),
    ):
        rng.shuffle(rows)
        for idx, row in enumerate(rows):
            parsed = extract(row)
            if parsed is None:
                continue
            ws_files, prompt, answers, meta_inp, meta_out = parsed
            meta_items.append((meta_inp, meta_out))
            if len(ev_out) < max_ev:
                h = hashlib.sha256(f'{dataset_name}|{split_name}|{idx}|{prompt[:80]}'.encode('utf-8')).hexdigest()[:10]
                tid = f'dspy_{dataset_name}_{split_name}_{h}'
                ev_out.append(
                    _materialize_evolve_task(
                        workspaces_root=ws_root,
                        verifiers_root=vf_root,
                        task_id=tid,
                        domain=domain,
                        task_family=f'dspy:{dataset_name}',
                        source_group=f'dspy:{dataset_name}:{split_name}:{h}',
                        split=split_name,
                        prompt=prompt,
                        workspace_files=ws_files,
                        verify_mode=verify_mode,
                        answers=answers,
                        python_bin=python_bin,
                    )
                )

    meta_train = _pack_meta_episodes(
        family=dataset_name,
        instruction=instruction,
        items=meta_train_items,
        support_worlds=support_worlds,
        query_worlds=query_worlds,
        split='train',
        max_episodes=max_meta_episodes_train,
    )
    meta_held = _pack_meta_episodes(
        family=dataset_name,
        instruction=instruction,
        items=meta_held_items,
        support_worlds=support_worlds,
        query_worlds=query_worlds,
        split='held_eval',
        max_episodes=max_meta_episodes_held,
    )
    return {
        'dataset': dataset_name,
        'evolve_train': evolve_train,
        'evolve_held': evolve_held,
        'meta_train': meta_train,
        'meta_held': meta_held,
    }


def _fetch_hf_server_rows(
    dataset: str,
    config: str,
    split: str,
    limit: int,
    *,
    strided: bool = False,
    timeout: float = 30.0,
) -> tuple[list[dict[str, Any]], list[str] | None]:
    """Fetch rows directly from Hugging Face's official Datasets Server HTTP API (zero extra deps)."""
    import urllib.parse
    import urllib.request

    rows: list[dict[str, Any]] = []
    label_names: list[str] | None = None
    num_batches = max(1, (limit + 99) // 100)
    total_rows: int | None = None

    def fetch_at(offset: int, length: int) -> list[dict[str, Any]]:
        nonlocal label_names, total_rows
        qs = urllib.parse.urlencode({
            'dataset': dataset,
            'config': config,
            'split': split,
            'offset': offset,
            'length': length,
        })
        url = f'https://datasets-server.huggingface.co/rows?{qs}'
        req = urllib.request.Request(url, headers={'User-Agent': 'natlang-dspy-ingest/1.0'})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode('utf-8'))
        if total_rows is None and isinstance(payload.get('num_rows_total'), int):
            total_rows = int(payload['num_rows_total'])
        if label_names is None:
            for feat in payload.get('features') or []:
                if isinstance(feat, Mapping) and feat.get('name') == 'label':
                    t = feat.get('type') or {}
                    if isinstance(t, Mapping) and isinstance(t.get('names'), list):
                        label_names = [str(x) for x in t['names']]
        out: list[dict[str, Any]] = []
        for item in payload.get('rows') or []:
            r = item.get('row') if isinstance(item, Mapping) else None
            if isinstance(r, Mapping):
                out.append(dict(r))
        return out

    # Probe first batch (always discovers total_rows & label names).
    first_len = min(100, limit)
    rows.extend(fetch_at(0, first_len))
    if len(rows) >= limit or len(rows) < first_len:
        return rows[:limit], label_names

    if strided and total_rows and total_rows > limit:
        # Spread remaining batches evenly across the full split (essential for label-sorted datasets like Banking77!).
        rem_batches = max(1, (limit - len(rows) + 49) // 50)
        stride = max(50, (total_rows - 100) // (rem_batches + 1))
        for b in range(1, rem_batches + 1):
            if len(rows) >= limit:
                break
            off = min(total_rows - 50, b * stride)
            rows.extend(fetch_at(off, min(50, limit - len(rows))))
        return rows[:limit], label_names

    offset = len(rows)
    while len(rows) < limit:
        batch_len = min(100, limit - len(rows))
        batch = fetch_at(offset, batch_len)
        if not batch:
            break
        rows.extend(batch)
        offset += len(batch)
        if len(batch) < batch_len:
            break
    return rows[:limit], label_names


def _load_hf_dataset(name: str, max_raw_train: int, max_raw_held: int):
    specs = {
        'hotpotqa': ('hotpotqa/hotpot_qa', 'distractor', 'train', 'validation', False),
        'gsm8k': ('openai/gsm8k', 'main', 'train', 'test', False),
        'banking77': ('PolyAI/banking77', 'default', 'train', 'test', True),
        'drop': ('ucinlp/drop', 'default', 'train', 'validation', False),
    }
    if name not in specs:
        raise ValueError(f'Unknown dataset: {name}')
    repo_id, cfg, tr_split, va_split, strided = specs[name]
    try:
        from datasets import load_dataset  # type: ignore

        ds_tr = load_dataset(repo_id, cfg if cfg != 'default' else None, split=f'{tr_split}[:{max_raw_train}]')
        ds_va = load_dataset(repo_id, cfg if cfg != 'default' else None, split=f'{va_split}[:{max_raw_held}]')
        feat = ds_tr.features.get('label')
        names = list(getattr(feat, 'names', []) or []) or None
        return list(ds_tr), list(ds_va), names
    except ImportError:
        tr_rows, names = _fetch_hf_server_rows(repo_id, cfg, tr_split, max_raw_train, strided=strided)
        va_rows, names2 = _fetch_hf_server_rows(repo_id, cfg, va_split, max_raw_held, strided=strided)
        return tr_rows, va_rows, names or names2


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out', required=True, help='Output directory for Evolve tasks & meta-learning JSONLs')
    p.add_argument('--datasets', nargs='+', default=['hotpotqa', 'gsm8k', 'banking77', 'drop'])
    p.add_argument('--max-train-evolve', type=int, default=80, help='Max Evolve train tasks per dataset')
    p.add_argument('--max-held-evolve', type=int, default=20, help='Max Evolve held_eval tasks per dataset')
    p.add_argument('--max-raw-train', type=int, default=800)
    p.add_argument('--max-raw-held', type=int, default=200)
    p.add_argument('--support-worlds', type=int, default=3)
    p.add_argument('--query-worlds', type=int, default=12)
    p.add_argument('--max-meta-train', type=int, default=24)
    p.add_argument('--max-meta-held', type=int, default=6)
    p.add_argument('--seed', type=int, default=42)
    p.add_argument('--python-bin', default=sys.executable)
    args = p.parse_args(argv)

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    all_ev_train: list[dict[str, Any]] = []
    all_ev_held: list[dict[str, Any]] = []
    all_meta_train: list[dict[str, Any]] = []
    all_meta_held: list[dict[str, Any]] = []
    per_ds_summary: dict[str, Any] = {}

    for ds_name in args.datasets:
        try:
            tr_rows, va_rows, labels = _load_hf_dataset(ds_name, args.max_raw_train, args.max_raw_held)
            res = ingest_from_rows(
                dataset_name=ds_name,
                train_rows=tr_rows,
                held_rows=va_rows,
                out_dir=out_dir,
                max_train_evolve=args.max_train_evolve,
                max_held_evolve=args.max_held_evolve,
                support_worlds=args.support_worlds,
                query_worlds=args.query_worlds,
                max_meta_episodes_train=args.max_meta_train,
                max_meta_episodes_held=args.max_meta_held,
                seed=args.seed,
                python_bin=args.python_bin,
                label_names=labels,
            )
            all_ev_train.extend(res['evolve_train'])
            all_ev_held.extend(res['evolve_held'])
            all_meta_train.extend(res['meta_train'])
            all_meta_held.extend(res['meta_held'])
            per_ds_summary[ds_name] = {
                'status': 'ok',
                'evolveTrain': len(res['evolve_train']),
                'evolveHeld': len(res['evolve_held']),
                'metaTrainEpisodes': len(res['meta_train']),
                'metaHeldEpisodes': len(res['meta_held']),
            }
        except Exception as exc:
            per_ds_summary[ds_name] = {'status': 'error', 'error': str(exc)}

    (out_dir / 'evolve_tasks_train.json').write_text(json.dumps(all_ev_train, indent=2) + '\n', encoding='utf-8')
    (out_dir / 'evolve_tasks_held.json').write_text(json.dumps(all_ev_held, indent=2) + '\n', encoding='utf-8')
    (out_dir / 'meta_pool_train.jsonl').write_text(
        ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in all_meta_train), encoding='utf-8'
    )
    (out_dir / 'meta_pool_held.jsonl').write_text(
        ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in all_meta_held), encoding='utf-8'
    )
    summary = {
        'outDir': str(out_dir),
        'evolveTrainTasks': len(all_ev_train),
        'evolveHeldTasks': len(all_ev_held),
        'metaTrainEpisodes': len(all_meta_train),
        'metaHeldEpisodes': len(all_meta_held),
        'datasets': per_ds_summary,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2))
    return 0 if all_ev_train else 1


if __name__ == '__main__':
    raise SystemExit(main())
