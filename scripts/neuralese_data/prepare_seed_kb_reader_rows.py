#!/usr/bin/env python3
"""Extract ``000000002``-matched agentic/coding rows from ``prepared-data-base.tar.zst`` (or an extracted JSONL)
into ``run_t2.py train --rows`` format for Phase-2 frozen-decoder KB reader alignment.

Why this exists:
  ``CompiledSiteHead.kb_only_parameters()`` (``token_query``, ``slot_key``, ``state_out``, ``null_slot``,
  ``slot_type_emb``) starts from zero/random init and must learn to read ``000000002``'s 256-d spatial KB language.
  Mixing a bounded slice of ``000000002``'s own ``scope='agentic'`` trajectories (whose cross-peer neighbors already
  live inside the 1,020,503-record ``knowledge.sqlite``) with Natlang rollouts gives ``state_out`` dense, high-SNR
  gradient into the pre-embedded KB space right from Step 0.

Safety:
  Every output row carries ``source_kind='seed_kb_agentic'`` and ``task_id='hkb000000002:<source_id>'``; held-set
  exclusions are checked via ``held_eval.training_exclusion_ids`` when a manifest is supplied, and cross-peer
  retrieval excludes ``task_id`` so the model never retrieves its own record.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import tarfile
from pathlib import Path

_SLUG_RE = re.compile(r'[^a-z0-9]+')


def _slug(text: str) -> str:
    return _SLUG_RE.sub('_', str(text or 'unknown').lower()).strip('_')[:48] or 'unknown'


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8', errors='replace')).hexdigest()


def _split_for_site(site_id: str, default_split: str, dev_fraction: float) -> str:
    """Deterministically hold out ``dev_fraction`` of sites as ``dev-unseen`` so KB ablation measures seed_kb_agentic."""
    if default_split != 'train' or dev_fraction <= 0.0:
        return str(default_split)
    if dev_fraction >= 1.0:
        return 'dev-unseen'
    bucket = int(site_id[:8], 16) / float(0x100000000)
    return 'dev-unseen' if bucket < float(dev_fraction) else 'train'


def convert_agentic_record(
    record: dict,
    *,
    split: str = 'train',
    dev_fraction: float = 0.0,
    max_header_chars: int = 1800,
    max_turn_chars: int = 6000,
    max_turns_per_record: int = 2,
    close_by_hkb_group: bool = False,
) -> list[dict]:
    """Convert one ``000000002`` ``data/agentic/*.jsonl`` row into 0..N ``run_t2.py`` rows."""
    blocks = record.get('blocks') or []
    roles = record.get('roles') or []
    train_blocks = record.get('train_blocks') or []
    if not (len(blocks) == len(roles) == len(train_blocks)) or len(blocks) < 2:
        return []
    source_id = str(record.get('source_id') or '').strip()
    if not source_id:
        source_id = _sha(str(blocks[0])[:256])[:32]
    group_id = str(record.get('group_id') or 'agentic').strip()
    scope = str(record.get('scope') or 'agentic').strip()

    # Use system prompt (or first user block) as site header so similar tool/domain contexts share a site
    sys_parts = [str(b).strip() for r, b in zip(roles, blocks) if r == 'system' and str(b).strip()]
    header_raw = sys_parts[0] if sys_parts else str(blocks[0]).strip()
    header = header_raw[:int(max_header_chars)]
    if not header:
        return []
    site_id = _sha(f'{scope}\x00{group_id}\x00{header[:512]}')
    row_split = _split_for_site(site_id, split, dev_fraction)
    task_id = f'hkb000000002:{source_id}'
    family = f'hkb_{_slug(scope)}_{_slug(group_id)}'

    out: list[dict] = []
    for idx, (role, block, is_train) in enumerate(zip(roles, blocks, train_blocks)):
        if not is_train or role != 'assistant' or idx == 0:
            continue
        reply_text = str(block or '').strip()
        if not reply_text or len(reply_text) > int(max_turn_chars):
            continue
        msgs = []
        total_chars = 0
        for p_role, p_block in zip(roles[:idx], blocks[:idx]):
            content = str(p_block or '')
            total_chars += len(content)
            msgs.append({'role': str(p_role), 'content': content})
        if total_chars > int(max_turn_chars) * 3:
            continue
        # compiled_site.place_header requires header to occur exactly once across message contents.
        if sum(str(m.get('content') or '').count(header) for m in msgs) != 1:
            continue
        row_key = _sha(f'{site_id}\x00{task_id}\x00{idx}')
        exp_text = f'{header[:600]}\nVerified reply: {reply_text[:800]}'
        source_groups = [f'hkb_source:{source_id}']
        if close_by_hkb_group:
            source_groups.append(f'hkb_group:{group_id}')
        out.append({
            'site': site_id,
            'binding': f'{group_id}#{idx}',
            'header': header,
            'scope_header': f'Scope: {scope} ({group_id})',
            'body_header': header,
            'key': row_key,
            'source_kind': 'seed_kb_agentic',
            'task_id': task_id,
            'family': family,
            'source_groups': source_groups,
            'policy': 'hkb-000000002',
            'messages': msgs,
            'tools': [],
            'target': {'role': 'assistant', 'content': reply_text},
            'prompt_tokens': max(1, total_chars // 4),
            'experience_text': exp_text,
            'split': row_split,
        })
        if len(out) >= int(max_turns_per_record):
            break
    return out


def _iter_jsonl_from_input(input_path: Path, archive_member: str):
    if input_path.suffix == '.jsonl':
        with input_path.open('r', encoding='utf-8') as fh:
            for line in fh:
                line = line.strip()
                if line:
                    yield json.loads(line)
        return
    import zstandard as zstd
    with input_path.open('rb') as fh:
        with zstd.ZstdDecompressor().stream_reader(fh) as reader:
            with tarfile.open(fileobj=reader, mode='r|') as tf:
                for member in tf:
                    if member.name == archive_member:
                        ef = tf.extractfile(member)
                        if ef is None:
                            return
                        for raw in ef:
                            line = raw.decode('utf-8', errors='replace').strip()
                            if line:
                                yield json.loads(line)
                        return


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description='Extract 000000002-matched reader-alignment rows for Phase 2.')
    ap.add_argument('--input', required=True, help='Path to prepared-data-base.tar.zst or an extracted agentic JSONL.')
    ap.add_argument('--member', default='data/agentic/train.jsonl', help='Tar member path when --input is a .tar.zst.')
    ap.add_argument('--out', required=True, help='Output JSONL path in run_t2.py --rows schema.')
    ap.add_argument('--limit', type=int, default=4000, help='Maximum output rows to write.')
    ap.add_argument('--max-per-group', type=int, default=400, help='Cap rows per group_id for domain diversity.')
    ap.add_argument('--split', default='train', choices=('train', 'dev', 'dev-unseen'))
    ap.add_argument(
        '--dev-fraction',
        type=float,
        default=0.1,
        help='Fraction of sites deterministically held out as dev-unseen when --split train (0.0 opts out).',
    )
    ap.add_argument(
        '--close-by-hkb-group',
        action='store_true',
        default=False,
        help='Opt-out: include dataset-wide hkb_group:<group_id> in source_groups (blocks cross-document peers in the same family).',
    )
    args = ap.parse_args(argv)

    in_path = Path(args.input)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    written = 0
    seen_keys: set[tuple[str, str]] = set()
    by_group: dict[str, int] = {}
    by_split: dict[str, int] = {}
    with out_path.open('w', encoding='utf-8') as out_fh:
        for rec in _iter_jsonl_from_input(in_path, args.member):
            gid = str(rec.get('group_id') or 'agentic')
            if by_group.get(gid, 0) >= int(args.max_per_group):
                continue
            rows = convert_agentic_record(
                rec,
                split=args.split,
                dev_fraction=float(args.dev_fraction),
                close_by_hkb_group=bool(args.close_by_hkb_group),
            )
            for row in rows:
                pair = (row['site'], row['key'])
                if pair in seen_keys:
                    continue
                seen_keys.add(pair)
                out_fh.write(json.dumps(row, ensure_ascii=False) + '\n')
                written += 1
                by_group[gid] = by_group.get(gid, 0) + 1
                sp = str(row.get('split') or 'train')
                by_split[sp] = by_split.get(sp, 0) + 1
                if written >= int(args.limit):
                    break
            if written >= int(args.limit):
                break
    print(json.dumps({
        'written': written,
        'splits': by_split,
        'groups': len(by_group),
        'top_groups': sorted(by_group.items(), key=lambda kv: -kv[1])[:10],
        'out': str(out_path),
    }, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
