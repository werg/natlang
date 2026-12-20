#!/usr/bin/env python3
"""Build fail-closed LFM3 1.7B `exp0_sft.py` chain bundles from converted `natlang evolve` batches.

Combines:
  1. Verified-passing LFM3 `executor_rollouts.jsonl` (exact on-policy `prompt_token_ids` + `completion_token_ids`).
  2. Verified-passing Inkling `executor_rollouts.jsonl` (cross-model distillation re-tokenized cleanly
     with LFM3's tokenizer & chat template so token IDs strictly belong to LFM3's vocabulary).
  3. Verified `opsd_repair_segments.jsonl` (verifier-guided passing repair trajectories).
  4. `librarian_rollouts.jsonl` (KB curation trajectories: ADD / GRADUATE / RETIRE decisions).

Fail-closed held-out isolation: drops every episode whose `task_id` or `source_group` collides with
`held-v2`, `held-v3`, `held-v4` manifests or the domain `exclusions.json`. Splits 95% train / 5% val
by deterministic `source_group` hash so validation is strictly source-group-disjoint.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import pickle
import sys
from pathlib import Path
from typing import Any

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT / "scripts"), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from ingest_evolve_tasks import load_held_exclusions  # noqa: E402
from scripts.neuralese_data.exp0_sft import chains_of as build_chains  # noqa: E402


def _load_extra_exclusions(paths: list[Path]) -> set[str]:
    out: set[str] = set()
    for p in paths:
        if not p.is_file():
            continue
        raw = p.read_text(encoding="utf-8").strip()
        if not raw:
            continue
        if raw.startswith(("{", "[")):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                out |= {str(x) for x in parsed if x}
            elif isinstance(parsed, dict):
                vals = parsed.get("excludedIds") or parsed.get("exclusions") or []
                out |= {str(x) for x in vals if x}
        else:
            out |= {l.strip() for l in raw.splitlines() if l.strip() and not l.strip().startswith("#")}
    return out


def _normalize_chat_message(msg: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(msg)
    tcs = out.get("tool_calls")
    if isinstance(tcs, list):
        for tc in tcs:
            fn = tc.get("function") if isinstance(tc, dict) else None
            if isinstance(fn, dict) and isinstance(fn.get("arguments"), str):
                raw_args = fn["arguments"]
                try:
                    parsed = json.loads(raw_args)
                    fn["arguments"] = parsed if isinstance(parsed, dict) else {"_value": parsed}
                except Exception:
                    fn["arguments"] = {"_raw": raw_args}
    return out


def _render_target_message(target: Any) -> dict[str, Any] | None:
    if isinstance(target, dict):
        msg = _normalize_chat_message(target)
        msg.setdefault("role", "assistant")
        return msg
    if isinstance(target, str) and target.strip():
        return {"role": "assistant", "content": target}
    return None


def _tokenize_turn_with_lfm3(tok: Any, turn: dict[str, Any], vocab_size: int) -> tuple[list[int], list[int]] | None:
    raw_msgs = turn.get("messages")
    tgt = _render_target_message(turn.get("target"))
    if not isinstance(raw_msgs, list) or not raw_msgs or tgt is None:
        return None
    msgs = [_normalize_chat_message(m) for m in raw_msgs if isinstance(m, dict)]
    if not msgs:
        return None
    tools = turn.get("tools") if isinstance(turn.get("tools"), list) and turn.get("tools") else None
    try:
        prompt_text = tok.apply_chat_template(
            msgs,
            tools=tools,
            tokenize=False,
            add_generation_prompt=True,
        )
        full_text = tok.apply_chat_template(
            [*msgs, tgt],
            tools=tools,
            tokenize=False,
            add_generation_prompt=False,
        )
    except Exception:
        return None
    if not isinstance(prompt_text, str) or not isinstance(full_text, str) or not full_text.startswith(prompt_text):
        return None
    p_ids = tok.encode(prompt_text, add_special_tokens=False)
    f_ids = tok.encode(full_text, add_special_tokens=False)
    if len(f_ids) <= len(p_ids) or f_ids[: len(p_ids)] != p_ids:
        c_ids = tok.encode(full_text[len(prompt_text) :], add_special_tokens=False)
    else:
        c_ids = f_ids[len(p_ids) :]
    if not p_ids or not c_ids:
        return None
    if max(p_ids) >= vocab_size or max(c_ids) >= vocab_size or min(p_ids) < 0 or min(c_ids) < 0:
        return None
    return p_ids, c_ids


def _episode_rows_from_rollout(
    rec: dict[str, Any],
    tok: Any,
    vocab_size: int,
    *,
    allow_exact_ids: bool,
    max_seq_len: int,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for idx, turn in enumerate(rec.get("turns") or ()):
        if not isinstance(turn, dict):
            continue
        p_ids: list[int] | None = None
        c_ids: list[int] | None = None
        if allow_exact_ids:
            rp = turn.get("prompt_token_ids")
            rc = turn.get("completion_token_ids")
            if (
                isinstance(rp, list)
                and rp
                and isinstance(rc, list)
                and rc
                and max(rp) < vocab_size
                and max(rc) < vocab_size
                and min(rp) >= 0
                and min(rc) >= 0
            ):
                p_ids = [int(x) for x in rp]
                c_ids = [int(x) for x in rc]
        if p_ids is None or c_ids is None:
            rendered = _tokenize_turn_with_lfm3(tok, turn, vocab_size)
            if rendered is None:
                continue
            p_ids, c_ids = rendered
        if len(p_ids) + len(c_ids) > max_seq_len:
            continue
        rows.append(
            {
                "invocation": str(turn.get("invocation_id") or "root"),
                "index": int(turn.get("turn_index", idx)),
                "prompt": np.asarray(p_ids, dtype=np.int64),
                "sample": np.asarray(c_ids, dtype=np.int64),
            }
        )
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description="Build LFM3 exp0_sft chains from converted evolve runs.")
    ap.add_argument("--base", required=True, help="HF LFM3 base model directory (for tokenizer)")
    ap.add_argument("--run-dir", action="append", default=[], help="Converted evolve run dir (repeatable)")
    ap.add_argument("--artifacts-dir", default="", help="evolve_adaptation_pipeline output dir")
    ap.add_argument("--manifest", action="append", default=[], help="Held-out manifest.json path")
    ap.add_argument("--exclusions", action="append", default=[], help="Extra exclusions.json path")
    ap.add_argument("--out-dir", required=True, help="Output dir for chains_train.pkl & chains_val.pkl")
    ap.add_argument("--max-len", type=int, default=24576, help="Max chain length in tokens")
    ap.add_argument("--val-mod", type=int, default=20, help="1/val_mod source groups go to val (default 5%)")
    args = ap.parse_args()

    from transformers import AutoTokenizer

    tok = AutoTokenizer.from_pretrained(args.base, local_files_only=True, trust_remote_code=True)
    vocab_size = max(int(getattr(tok, "vocab_size", 0)), len(tok))
    excluded, excl_sources = load_held_exclusions(args.manifest or None)
    excluded |= _load_extra_exclusions([Path(p) for p in args.exclusions])

    train_eps: list[dict[str, Any]] = []
    val_eps: list[dict[str, Any]] = []
    seen_ep_ids: set[str] = set()
    stats: dict[str, int] = {
        "lfm3_exec_eps": 0,
        "inkling_exec_eps": 0,
        "opsd_repair_eps": 0,
        "librarian_eps": 0,
        "dropped_excluded": 0,
        "dropped_failed": 0,
        "dropped_empty": 0,
    }

    def _ingest_file(path: Path, kind: str, round_name: str) -> None:
        if not path.is_file():
            return
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                if kind in ("exec", "repair") and not rec.get("passed"):
                    stats["dropped_failed"] += 1
                    continue
                if rec.get("split") and rec.get("split") != "train":
                    stats["dropped_excluded"] += 1
                    continue
                task_id = str(rec.get("task_id") or "")
                sg = str(rec.get("source_group") or task_id)
                if task_id in excluded or sg in excluded:
                    stats["dropped_excluded"] += 1
                    continue
                ep_id = str(rec.get("episode_id") or f"{kind}:{round_name}:{task_id}:{len(seen_ep_ids)}")
                if ep_id in seen_ep_ids:
                    continue
                seen_ep_ids.add(ep_id)
                model_id = str(rec.get("model_id") or "").lower()
                is_lfm3 = "lfm3" in model_id or ("lfm3" in round_name.lower()) or ("w20" in round_name.lower())
                rows = _episode_rows_from_rollout(
                    rec,
                    tok,
                    vocab_size,
                    allow_exact_ids=(kind == "exec" and is_lfm3),
                    max_seq_len=args.max_len,
                )
                if not rows:
                    stats["dropped_empty"] += 1
                    continue
                ep = {"task_id": task_id or ep_id, "round": round_name, "rows": rows}
                bucket = int(hashlib.blake2b(sg.encode("utf-8"), digest_size=2).hexdigest(), 16) % max(2, args.val_mod)
                if bucket == 0:
                    val_eps.append(ep)
                else:
                    train_eps.append(ep)
                if kind == "exec":
                    stats["lfm3_exec_eps" if is_lfm3 else "inkling_exec_eps"] += 1
                elif kind == "repair":
                    stats["opsd_repair_eps"] += 1
                else:
                    stats["librarian_eps"] += 1

    for rdir_s in args.run_dir:
        rdir = Path(rdir_s)
        conv = rdir / "converted" if (rdir / "converted").is_dir() else rdir
        _ingest_file(conv / "executor_rollouts.jsonl", "exec", rdir.name)
        _ingest_file(conv / "architect_distill_traces.jsonl", "exec", f"{rdir.name}:arch")

    if args.artifacts_dir:
        adir = Path(args.artifacts_dir)
        _ingest_file(adir / "opsd_repair_segments.jsonl", "repair", "opsd_repair")
        _ingest_file(adir / "librarian_rollouts.jsonl", "librarian", "librarian_kb")

    train_chains = build_chains(train_eps, max_len=args.max_len)
    val_chains = build_chains(val_eps, max_len=args.max_len)

    def _tok_counts(chains: list[dict[str, Any]]) -> tuple[int, int]:
        fwd = sum(int(len(c["ids"])) for c in chains)
        loss = sum(int(length) for c in chains for _, length, _ in c["segs"])
        return fwd, loss

    tr_fwd, tr_loss = _tok_counts(train_chains)
    va_fwd, va_loss = _tok_counts(val_chains)

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "stats": stats,
        "exclusion_sources": excl_sources,
        "exclusion_count": len(excluded),
        "train_chains": len(train_chains),
        "train_fwd_tokens": tr_fwd,
        "train_loss_tokens": tr_loss,
        "val_chains": len(val_chains),
        "val_fwd_tokens": va_fwd,
        "val_loss_tokens": va_loss,
    }
    with (out_dir / "chains_train.pkl").open("wb") as fh:
        pickle.dump({"chains": train_chains, "meta": meta}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    with (out_dir / "chains_val.pkl").open("wb") as fh:
        pickle.dump({"chains": val_chains, "meta": meta}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    (out_dir / "summary.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
