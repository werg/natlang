#!/usr/bin/env python3
"""Prepare a strictly permissively-licensed REAL-IMAGE dataset for Vision Bridge projector alignment.

Sources (all verified real-world images, strictly permissive licenses, zero synthetic/procedural worlds):
- ``cord_v2``        : ``naver-clova-ix/cord-v2`` (CC-BY-4.0) — real restaurant receipts (JSON + total extraction)
- ``sroie``          : ``jsdnrs/ICDAR2019-SROIE`` (CC-BY-4.0) — real scanned receipts (entity JSON + field QA)
- ``docvqa``         : ``pixparse/docvqa-single-page-questions`` (MIT) — real scanned UCSF documents (DocVQA QA)
- ``infographicvqa`` : ``lmms-lab/DocVQA`` ``InfographicVQA`` split (Apache-2.0) — real web infographics (QA)

Enforces strict source-document AND image-SHA256 disjointness between ``train.jsonl`` and ``eval.jsonl``,
verifies HuggingFace Hub dataset licenses against an explicit permissive allowlist before downloading shards,
and reads parquet directly via ``huggingface_hub`` + ``pyarrow`` (zero ``datasets`` or ``torchvision`` dependency).
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
_NEURALESE_SRC = REPO_ROOT / "training" / "neuralese"
if str(_NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(_NEURALESE_SRC))

from natlang_neuralese.common.code_provenance import code_provenance  # noqa: E402
from natlang_neuralese.common.hashing import sha256_hex  # noqa: E402
from natlang_neuralese.common.jsonio import json_line, utc_now_iso, write_json_durable  # noqa: E402

PERMISSIVE_LICENSES = frozenset({"mit", "apache-2.0", "cc-by-4.0", "bsd-3-clause", "cc0-1.0"})


@dataclass(frozen=True)
class SourceSpec:
    name: str
    hf_repo: str
    expected_license: str
    train_prefix: str
    eval_prefix: str
    description: str


SOURCES: dict[str, SourceSpec] = {
    "cord_v2": SourceSpec(
        name="cord_v2",
        hf_repo="naver-clova-ix/cord-v2",
        expected_license="cc-by-4.0",
        train_prefix="data/train-",
        eval_prefix="data/validation-",
        description="Real restaurant receipts with structured line-item & total annotations (CORD-v2)",
    ),
    "sroie": SourceSpec(
        name="sroie",
        hf_repo="jsdnrs/ICDAR2019-SROIE",
        expected_license="cc-by-4.0",
        train_prefix="data/train-",
        eval_prefix="data/test-",
        description="Real scanned receipts with company, date, address, and total entities (ICDAR2019-SROIE)",
    ),
    "docvqa": SourceSpec(
        name="docvqa",
        hf_repo="pixparse/docvqa-single-page-questions",
        expected_license="mit",
        train_prefix="data/train-",
        eval_prefix="data/validation-",
        description="Real scanned UCSF Industry Documents Library pages with document QA (DocVQA)",
    ),
    "infographicvqa": SourceSpec(
        name="infographicvqa",
        hf_repo="lmms-lab/DocVQA",
        expected_license="apache-2.0",
        train_prefix="InfographicVQA/train-",
        eval_prefix="InfographicVQA/validation-",
        description="Real web infographics with visual reading & reasoning QA (InfographicVQA)",
    ),
}

DEFAULT_SOURCES = ("cord_v2", "sroie", "docvqa", "infographicvqa")


def detect_image_extension(raw_bytes: bytes, fallback_path: str | None = None) -> str:
    """Detect image file extension from magic bytes without requiring Pillow."""
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return ".webp"
    if raw_bytes.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if raw_bytes.startswith((b"II*\x00", b"MM\x00*")):
        return ".tif"
    if raw_bytes.startswith(b"BM"):
        return ".bmp"
    if fallback_path:
        suffix = Path(fallback_path).suffix.lower()
        if suffix in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".tif", ".tiff", ".bmp"):
            return ".jpg" if suffix == ".jpeg" else suffix
    return ".png"


def _normalize_card_licenses(raw_license: Any) -> list[str]:
    if raw_license is None:
        return []
    if isinstance(raw_license, str):
        return [raw_license.strip().lower()]
    if isinstance(raw_license, (list, tuple)):
        return [str(item).strip().lower() for item in raw_license if item]
    return [str(raw_license).strip().lower()]


def inspect_source_metadata(spec: SourceSpec, api: Any) -> tuple[str, list[str], list[str]]:
    """Fetch HF Hub metadata, strictly verify permissive license, and list train/eval parquet shards."""
    info = api.dataset_info(spec.hf_repo, files_metadata=False)
    if getattr(info, "gated", False):
        raise RuntimeError(f"dataset {spec.hf_repo} is gated; refusing automatic download")
    card = info.card_data.to_dict() if info.card_data else {}
    licenses = _normalize_card_licenses(card.get("license"))
    if not licenses:
        raise RuntimeError(f"dataset {spec.hf_repo} declares no license in Hub metadata; refusing")
    matched = [lic for lic in licenses if lic in PERMISSIVE_LICENSES]
    if not matched:
        raise RuntimeError(
            f"dataset {spec.hf_repo} license {licenses} is not in permissive allowlist {sorted(PERMISSIVE_LICENSES)}"
        )
    verified_license = spec.expected_license if spec.expected_license in matched else matched[0]
    parquets = sorted(
        f.rfilename for f in (info.siblings or []) if f.rfilename.endswith(".parquet")
    )
    train_shards = [p for p in parquets if p.startswith(spec.train_prefix)]
    eval_shards = [p for p in parquets if p.startswith(spec.eval_prefix)]
    if not train_shards or not eval_shards:
        raise RuntimeError(
            f"dataset {spec.hf_repo} missing expected shards: train({spec.train_prefix})={len(train_shards)}, "
            f"eval({spec.eval_prefix})={len(eval_shards)}"
        )
    return verified_license, train_shards, eval_shards


def _iter_parquet_rows(repo_id: str, shards: Sequence[str], *, batch_size: int = 128) -> Iterator[dict[str, Any]]:
    from huggingface_hub import hf_hub_download
    import pyarrow.parquet as pq

    for shard in shards:
        local_path = hf_hub_download(repo_id=repo_id, filename=shard, repo_type="dataset")
        pf = pq.ParquetFile(local_path)
        for batch in pf.iter_batches(batch_size=batch_size):
            cols = batch.to_pydict()
            n_rows = len(next(iter(cols.values()))) if cols else 0
            for i in range(n_rows):
                yield {k: v[i] for k, v in cols.items()}


def _extract_image_blob(row: dict[str, Any]) -> tuple[bytes, str | None] | None:
    img = row.get("image")
    if isinstance(img, dict):
        raw = img.get("bytes")
        path = img.get("path")
        if isinstance(raw, (bytes, bytearray)) and len(raw) > 0:
            return bytes(raw), (str(path) if path else None)
    return None


def _save_image_once(
    out_dir: Path,
    source_name: str,
    raw_bytes: bytes,
    fallback_path: str | None,
) -> tuple[str, str]:
    digest = sha256_hex(raw_bytes)
    ext = detect_image_extension(raw_bytes, fallback_path)
    rel_path = f"images/{source_name}/{digest[:16]}{ext}"
    full_path = out_dir / rel_path
    if not full_path.is_file():
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(raw_bytes)
    return digest, rel_path


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(str(value).strip().split())


def _rows_from_cord_v2(
    row: dict[str, Any],
    *,
    image_sha: str,
    rel_path: str,
    split_name: str,
    row_idx: int,
    verified_license: str,
) -> list[dict[str, Any]]:
    raw_gt = row.get("ground_truth")
    if not isinstance(raw_gt, str) or not raw_gt.strip():
        return []
    try:
        parsed = json.loads(raw_gt)
    except ValueError:
        return []
    gt_parse = parsed.get("gt_parse")
    if not isinstance(gt_parse, dict) or not gt_parse:
        return []

    doc_id = f"cord_v2:{image_sha[:16]}"
    compact_json = json.dumps(gt_parse, ensure_ascii=False, separators=(",", ":"))
    out: list[dict[str, Any]] = []

    total_block = gt_parse.get("total") if isinstance(gt_parse.get("total"), dict) else {}
    total_price = _clean_text(total_block.get("total_price"))
    if total_price:
        out.append(
            {
                "id": f"cord_v2:{split_name}:{row_idx:06d}:total",
                "source": "cord_v2",
                "hf_repo": SOURCES["cord_v2"].hf_repo,
                "license": verified_license,
                "task_type": "receipt_total_qa",
                "source_doc_id": doc_id,
                "image_sha256": image_sha,
                "image_path": rel_path,
                "prompt": "What is the total price on this receipt? Answer with only the total amount.",
                "answer": total_price,
                "answers": [total_price],
            }
        )
    if len(compact_json) <= 1200:
        out.append(
            {
                "id": f"cord_v2:{split_name}:{row_idx:06d}:json",
                "source": "cord_v2",
                "hf_repo": SOURCES["cord_v2"].hf_repo,
                "license": verified_license,
                "task_type": "receipt_json_extraction",
                "source_doc_id": doc_id,
                "image_sha256": image_sha,
                "image_path": rel_path,
                "prompt": "Extract the structured receipt fields (menu items, subtotals, and totals) from this image as compact JSON.",
                "answer": compact_json,
                "answers": [compact_json],
            }
        )
    return out


def _rows_from_sroie(
    row: dict[str, Any],
    *,
    image_sha: str,
    rel_path: str,
    split_name: str,
    row_idx: int,
    verified_license: str,
) -> list[dict[str, Any]]:
    entities = row.get("entities")
    if not isinstance(entities, dict):
        return []
    cleaned = {k: _clean_text(entities.get(k)) for k in ("company", "date", "address", "total")}
    if not any(cleaned.values()):
        return []
    key = _clean_text(row.get("key")) or image_sha[:16]
    doc_id = f"sroie:{key}"
    out: list[dict[str, Any]] = []
    if cleaned["company"] and cleaned["total"]:
        compact = json.dumps(cleaned, ensure_ascii=False, separators=(",", ":"))
        out.append(
            {
                "id": f"sroie:{split_name}:{row_idx:06d}:entities",
                "source": "sroie",
                "hf_repo": SOURCES["sroie"].hf_repo,
                "license": verified_license,
                "task_type": "receipt_entity_json",
                "source_doc_id": doc_id,
                "image_sha256": image_sha,
                "image_path": rel_path,
                "prompt": "Extract company, date, address, and total from this scanned receipt as compact JSON.",
                "answer": compact,
                "answers": [compact],
            }
        )
    if cleaned["total"]:
        out.append(
            {
                "id": f"sroie:{split_name}:{row_idx:06d}:total",
                "source": "sroie",
                "hf_repo": SOURCES["sroie"].hf_repo,
                "license": verified_license,
                "task_type": "receipt_total_qa",
                "source_doc_id": doc_id,
                "image_sha256": image_sha,
                "image_path": rel_path,
                "prompt": "What is the total amount printed on this receipt? Answer with only the amount.",
                "answer": cleaned["total"],
                "answers": [cleaned["total"]],
            }
        )
    elif cleaned["company"]:
        out.append(
            {
                "id": f"sroie:{split_name}:{row_idx:06d}:company",
                "source": "sroie",
                "hf_repo": SOURCES["sroie"].hf_repo,
                "license": verified_license,
                "task_type": "receipt_vendor_qa",
                "source_doc_id": doc_id,
                "image_sha256": image_sha,
                "image_path": rel_path,
                "prompt": "What is the company or merchant name on this receipt? Answer with only the name.",
                "answer": cleaned["company"],
                "answers": [cleaned["company"]],
            }
        )
    return out


def _rows_from_docvqa(
    row: dict[str, Any],
    *,
    image_sha: str,
    rel_path: str,
    split_name: str,
    row_idx: int,
    verified_license: str,
) -> list[dict[str, Any]]:
    question = _clean_text(row.get("question"))
    raw_answers = row.get("answers") or []
    answers = [_clean_text(a) for a in raw_answers if _clean_text(a)]
    if not question or not answers:
        return []
    meta = row.get("other_metadata") if isinstance(row.get("other_metadata"), dict) else {}
    # Group by UCSF document ID so sibling pages of the same document never split across train and eval.
    ucsf_id = _clean_text(meta.get("ucsf_document_id"))
    doc_key = ucsf_id or _clean_text(meta.get("doc_id")) or _clean_text(meta.get("image")) or image_sha[:16]
    doc_id = f"docvqa:{doc_key}"
    qid = row.get("question_id", row_idx)
    return [
        {
            "id": f"docvqa:{split_name}:{qid}",
            "source": "docvqa",
            "hf_repo": SOURCES["docvqa"].hf_repo,
            "license": verified_license,
            "task_type": "document_vqa",
            "source_doc_id": doc_id,
            "image_sha256": image_sha,
            "image_path": rel_path,
            "prompt": f"Answer the question concisely based on the document image.\nQuestion: {question}",
            "answer": answers[0],
            "answers": list(dict.fromkeys(answers)),
        }
    ]


def _rows_from_infographicvqa(
    row: dict[str, Any],
    *,
    image_sha: str,
    rel_path: str,
    split_name: str,
    row_idx: int,
    verified_license: str,
) -> list[dict[str, Any]]:
    question = _clean_text(row.get("question"))
    raw_answers = row.get("answers") or []
    answers = [_clean_text(a) for a in raw_answers if _clean_text(a)]
    if not question or not answers:
        return []
    img_meta = row.get("image") if isinstance(row.get("image"), dict) else {}
    doc_key = _clean_text(img_meta.get("path")) or _clean_text(row.get("image_url")) or image_sha[:16]
    doc_id = f"infographicvqa:{doc_key}"
    qid = _clean_text(row.get("questionId")) or str(row_idx)
    return [
        {
            "id": f"infographicvqa:{split_name}:{qid}",
            "source": "infographicvqa",
            "hf_repo": SOURCES["infographicvqa"].hf_repo,
            "license": verified_license,
            "task_type": "infographic_vqa",
            "source_doc_id": doc_id,
            "image_sha256": image_sha,
            "image_path": rel_path,
            "prompt": f"Answer the question concisely based on the infographic image.\nQuestion: {question}",
            "answer": answers[0],
            "answers": list(dict.fromkeys(answers)),
        }
    ]


_ROW_BUILDERS = {
    "cord_v2": _rows_from_cord_v2,
    "sroie": _rows_from_sroie,
    "docvqa": _rows_from_docvqa,
    "infographicvqa": _rows_from_infographicvqa,
}


def collect_split_for_source(
    spec: SourceSpec,
    *,
    shards: Sequence[str],
    split_name: str,
    out_dir: Path,
    verified_license: str,
    limit: int | None,
    max_per_doc: int,
    blocked_doc_ids: set[str],
    blocked_image_shas: set[str],
) -> tuple[list[dict[str, Any]], set[str], set[str], int]:
    """Stream parquet shards for one source split, saving images and enforcing doc/image disjointness."""
    builder = _ROW_BUILDERS[spec.name]
    rows_out: list[dict[str, Any]] = []
    seen_docs: set[str] = set()
    seen_image_shas: set[str] = set()
    per_doc_counts: dict[str, int] = {}
    skipped_overlap = 0

    for row_idx, raw_row in enumerate(_iter_parquet_rows(spec.hf_repo, shards)):
        blob = _extract_image_blob(raw_row)
        if blob is None:
            continue
        raw_bytes, fallback_path = blob
        img_sha = sha256_hex(raw_bytes)
        if img_sha in blocked_image_shas:
            skipped_overlap += 1
            continue

        ext = detect_image_extension(raw_bytes, fallback_path)
        rel_path = f"images/{spec.name}/{img_sha[:16]}{ext}"
        candidates = builder(
            raw_row,
            image_sha=img_sha,
            rel_path=rel_path,
            split_name=split_name,
            row_idx=row_idx,
            verified_license=verified_license,
        )
        if not candidates:
            continue

        doc_id = candidates[0]["source_doc_id"]
        if doc_id in blocked_doc_ids:
            skipped_overlap += 1
            continue
        used_for_doc = per_doc_counts.get(doc_id, 0)
        if used_for_doc >= max_per_doc:
            continue

        remaining_for_doc = max_per_doc - used_for_doc
        remaining_total = None if limit is None else (limit - len(rows_out))
        take = candidates[:remaining_for_doc]
        if remaining_total is not None:
            take = take[:remaining_total]
        if not take:
            break

        _save_image_once(out_dir, spec.name, raw_bytes, fallback_path)
        rows_out.extend(take)
        per_doc_counts[doc_id] = used_for_doc + len(take)
        seen_docs.add(doc_id)
        seen_image_shas.add(img_sha)

        if limit is not None and len(rows_out) >= limit:
            break

    return rows_out, seen_docs, seen_image_shas, skipped_overlap


def prepare_dataset(
    *,
    out_dir: Path,
    source_names: Sequence[str],
    limit_per_source: int | None = None,
    eval_limit_per_source: int | None = None,
    max_per_doc: int = 2,
    seed: int = 42,
) -> dict[str, Any]:
    """Download, verify licenses, enforce strict document-disjoint splits, and write train/eval JSONL."""
    from huggingface_hub import HfApi

    unknown = [s for s in source_names if s not in SOURCES]
    if unknown:
        raise ValueError(f"unknown sources {unknown}; available: {sorted(SOURCES)}")

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    api = HfApi()
    eval_cap = eval_limit_per_source
    if eval_cap is None:
        eval_cap = min(limit_per_source, 200) if limit_per_source is not None else 250

    all_train: list[dict[str, Any]] = []
    all_eval: list[dict[str, Any]] = []
    all_eval_docs: set[str] = set()
    all_eval_shas: set[str] = set()
    all_train_docs: set[str] = set()
    all_train_shas: set[str] = set()
    per_source_summary: dict[str, Any] = {}

    for name in source_names:
        spec = SOURCES[name]
        verified_license, train_shards, eval_shards = inspect_source_metadata(spec, api)

        # Build eval FIRST so its source_doc_ids and image SHA-256s are strictly excluded from train.
        eval_rows, eval_docs, eval_shas, _ = collect_split_for_source(
            spec,
            shards=eval_shards,
            split_name="eval",
            out_dir=out_dir,
            verified_license=verified_license,
            limit=eval_cap,
            max_per_doc=max_per_doc,
            blocked_doc_ids=set(),
            blocked_image_shas=set(),
        )
        train_rows, train_docs, train_shas, skipped_overlap = collect_split_for_source(
            spec,
            shards=train_shards,
            split_name="train",
            out_dir=out_dir,
            verified_license=verified_license,
            limit=limit_per_source,
            max_per_doc=max_per_doc,
            blocked_doc_ids=eval_docs,
            blocked_image_shas=eval_shas,
        )

        all_eval.extend(eval_rows)
        all_train.extend(train_rows)
        all_eval_docs.update(eval_docs)
        all_eval_shas.update(eval_shas)
        all_train_docs.update(train_docs)
        all_train_shas.update(train_shas)

        per_source_summary[name] = {
            "hf_repo": spec.hf_repo,
            "license": verified_license,
            "description": spec.description,
            "train_rows": len(train_rows),
            "train_unique_docs": len(train_docs),
            "eval_rows": len(eval_rows),
            "eval_unique_docs": len(eval_docs),
            "train_skipped_eval_overlap": skipped_overlap,
        }

    # Global cross-source disjointness assertion (covers identical images across sources too).
    doc_overlap = all_train_docs & all_eval_docs
    sha_overlap = all_train_shas & all_eval_shas
    if doc_overlap or sha_overlap:
        # Filter any cross-source image-SHA collision out of train so strict disjointness always holds.
        all_train = [
            row
            for row in all_train
            if row["source_doc_id"] not in all_eval_docs and row["image_sha256"] not in all_eval_shas
        ]
        all_train_docs = {row["source_doc_id"] for row in all_train}
        all_train_shas = {row["image_sha256"] for row in all_train}
    assert all_train_docs.isdisjoint(all_eval_docs), "train/eval source_doc_id overlap detected"
    assert all_train_shas.isdisjoint(all_eval_shas), "train/eval image_sha256 overlap detected"

    rng = random.Random(seed)
    rng.shuffle(all_train)
    rng.shuffle(all_eval)

    train_path = out_dir / "train.jsonl"
    eval_path = out_dir / "eval.jsonl"
    with train_path.open("w", encoding="utf-8", newline="\n") as handle:
        for row in all_train:
            handle.write(json_line(row))
    with eval_path.open("w", encoding="utf-8", newline="\n") as handle:
        for row in all_eval:
            handle.write(json_line(row))

    summary = {
        "schema": "natlang.vision-projector-align-dataset/1",
        "created_at": utc_now_iso(),
        "code_provenance": code_provenance(),
        "out_dir": str(out_dir),
        "train_manifest": str(train_path),
        "eval_manifest": str(eval_path),
        "train_rows": len(all_train),
        "eval_rows": len(all_eval),
        "train_unique_docs": len(all_train_docs),
        "eval_unique_docs": len(all_eval_docs),
        "train_unique_images": len(all_train_shas),
        "eval_unique_images": len(all_eval_shas),
        "doc_disjoint_verified": True,
        "image_sha_disjoint_verified": True,
        "sources": per_source_summary,
    }
    write_json_durable(out_dir / "dataset_summary.json", summary)
    return summary


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Prepare strictly permissively-licensed real-image train/eval data for Vision Bridge alignment."
    )
    p.add_argument("--out-dir", type=str, required=True, help="Directory for images/, train.jsonl, and eval.jsonl.")
    p.add_argument(
        "--sources",
        type=str,
        default=",".join(DEFAULT_SOURCES),
        help=f"Comma-separated source names (default: {','.join(DEFAULT_SOURCES)}).",
    )
    p.add_argument(
        "--limit-per-source",
        type=int,
        default=None,
        help="Optional cap on training examples per source (e.g. 10 for smoke test, 2000 for fast alignment).",
    )
    p.add_argument(
        "--eval-limit-per-source",
        type=int,
        default=None,
        help="Optional cap on held-out eval examples per source (default: min(limit, 200) or 250).",
    )
    p.add_argument(
        "--max-per-doc",
        type=int,
        default=2,
        help="Maximum examples admitted per unique source document (default: 2).",
    )
    p.add_argument("--seed", type=int, default=42)
    return p


def main(argv: Sequence[str] | None = None) -> int:
    args = build_arg_parser().parse_args(argv)
    source_names = [s.strip() for s in args.sources.split(",") if s.strip()]
    summary = prepare_dataset(
        out_dir=Path(args.out_dir),
        source_names=source_names,
        limit_per_source=args.limit_per_source,
        eval_limit_per_source=args.eval_limit_per_source,
        max_per_doc=args.max_per_doc,
        seed=args.seed,
    )
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
