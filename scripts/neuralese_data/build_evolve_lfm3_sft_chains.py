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
import gzip
import hashlib
import json
import os
import pickle
import sys
from pathlib import Path
from typing import Any, Sequence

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


_MALFORMED_TOOL_ERR_MARKERS = (
    "invalid json",
    "json parse",
    "jsondecodeerror",
    "malformed tool",
    "invalid tool arguments",
    "unknown tool",
    "tool call parse",
    "unexpected end of json",
    "syntaxerror",
    "schema validation failed",
)


def _is_malformed_turn(turn: dict[str, Any], next_turn: dict[str, Any] | None = None) -> bool:
    """Detect a malformed/truncated assistant turn (INTELLECT-4 Sec. 3.2.1 loss-masking filter).

    Matches:
      1. Truncated completions (`finish_reason == "length"`).
      2. Tool calls whose serialized `arguments` fail JSON parsing.
      3. Non-final turns whose immediate tool feedback in `next_turn` reports a malformed/unknown
         tool-call or JSON-parse error.
    """
    finish = str(turn.get("finish_reason") or turn.get("stop_reason") or "").strip().lower()
    if finish == "length":
        return True
    if bool(turn.get("malformed_tool_call")) or bool(turn.get("format_violation")):
        return True
    tgt = turn.get("target")
    if isinstance(tgt, dict):
        tcalls = tgt.get("tool_calls")
        if isinstance(tcalls, list):
            for tc in tcalls:
                if not isinstance(tc, dict):
                    return True
                fn = tc.get("function") if isinstance(tc.get("function"), dict) else tc
                raw_args = fn.get("arguments")
                if isinstance(raw_args, str):
                    s = raw_args.strip()
                    if s:
                        try:
                            json.loads(s)
                        except Exception:
                            return True
    if isinstance(next_turn, dict):
        next_msgs = next_turn.get("messages")
        if isinstance(next_msgs, list) and next_msgs:
            # Inspect trailing tool messages appended right after this turn.
            for msg in reversed(next_msgs):
                if not isinstance(msg, dict):
                    break
                if str(msg.get("role") or "") != "tool":
                    break
                c = str(msg.get("content") or "").lower()
                if any(marker in c for marker in _MALFORMED_TOOL_ERR_MARKERS):
                    return True
    return False


def _episode_rows_from_rollout(
    rec: dict[str, Any],
    tok: Any,
    vocab_size: int,
    *,
    allow_exact_ids: bool,
    max_seq_len: int,
    max_masked_malformed_turns: int = 3,
    mask_stats: dict[str, int] | None = None,
) -> list[dict[str, Any]]:
    raw_turns = [t for t in (rec.get("turns") or ()) if isinstance(t, dict)]
    if not raw_turns:
        return []
    skip_indices: set[int] = set()
    if max_masked_malformed_turns > 0:
        for i, turn in enumerate(raw_turns):
            nxt = raw_turns[i + 1] if i + 1 < len(raw_turns) else None
            if _is_malformed_turn(turn, nxt):
                # Never salvage an episode whose FINAL turn is malformed/truncated, or with > cap bad turns.
                if i == len(raw_turns) - 1 or len(skip_indices) >= max_masked_malformed_turns:
                    if mask_stats is not None:
                        mask_stats["dropped_malformed"] = mask_stats.get("dropped_malformed", 0) + 1
                    return []
                skip_indices.add(i)
        if skip_indices and mask_stats is not None:
            mask_stats["masked_malformed_turns"] = mask_stats.get("masked_malformed_turns", 0) + len(skip_indices)

    rows: list[dict[str, Any]] = []
    for idx, turn in enumerate(raw_turns):
        if idx in skip_indices:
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
        row_entry: dict[str, Any] = {
            "invocation": str(turn.get("invocation_id") or "root"),
            "index": int(turn.get("turn_index", idx)),
            "prompt": np.asarray(p_ids, dtype=np.int64),
            "sample": np.asarray(c_ids, dtype=np.int64),
        }
        if turn.get("teacher_topk") is not None:
            row_entry["teacher_topk"] = turn["teacher_topk"]
        if bool(turn.get("on_policy_only", rec.get("on_policy_only", False))):
            row_entry["on_policy_only"] = True
        rows.append(row_entry)
    return rows


def _decision_record_excluded(rec: dict[str, Any], excluded: set[str], *, allow_missing_split: bool = False) -> bool:
    split = rec.get("split")
    norm_split = str(split).strip().lower() if split is not None else ""
    if norm_split:
        if norm_split != "train":
            return True
    elif not allow_missing_split:
        return True
    for key in ("task_id", "taskId", "id", "source_group", "sourceGroup", "task_family", "taskFamily"):
        val = rec.get(key)
        if val and str(val) in excluded:
            return True
    for key in ("task_ids", "taskIds", "source_groups", "sourceGroups"):
        vals = rec.get(key) or ()
        if any(str(v) in excluded for v in vals if v):
            return True
    return False


def harvest_evolve_decision_rows(
    run_dirs: Sequence[Path | str],
    *,
    artifacts_dir: Path | str | None = None,
    excluded: set[str] | None = None,
    manifests: Sequence[str] | None = None,
    extra_exclusions: Sequence[Path] | None = None,
    out_path: Path | str | None = None,
) -> dict[str, Any]:
    """Harvest real binary/finite decision rows for `train_decision_head.py` from evolve runs.

    Sources (strictly excluding held tasks/source groups and non-`train` splits):
      1. `kb_curation_episodes.jsonl` / `kb_curation_rows.jsonl` -> keep/drop KB curation decisions (`["keep", "drop"]`)
      2. `adaptation_meta_rows.jsonl` / `adaptation_episodes.jsonl` -> admit/reject adaptation decisions (`["admit", "reject"]`)
      3. `executor_trajectories.jsonl` / `executor_rollouts.jsonl` -> verified pass/retry routing decisions (`["pass", "retry"]`)
    """
    if excluded is None:
        excl, _ = load_held_exclusions(list(manifests) if manifests else None)
        excl |= _load_extra_exclusions([Path(p) for p in (extra_exclusions or ())])
    else:
        excl = set(excluded)

    rows: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    counts = {
        "kb_curation": 0,
        "adaptation_admit": 0,
        "executor_routing": 0,
        "dropped_excluded": 0,
    }

    def _iter_jsonl_safe(path: Path):
        if not path.is_file():
            gz = Path(f"{path}.gz")
            if gz.is_file():
                path = gz
            else:
                return
        fh = gzip.open(path, "rt", encoding="utf-8", newline="\n") if path.suffix == ".gz" else path.open("r", encoding="utf-8", newline="\n")
        with fh:
            for line in fh:
                s = line.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                except Exception:
                    continue
                if isinstance(obj, dict):
                    yield obj

    def _add_row(dedup_key: str, kind: str, row: dict[str, Any]) -> None:
        if dedup_key in seen_keys:
            return
        seen_keys.add(dedup_key)
        rows.append(row)
        counts[kind] += 1

    search_roots: list[Path] = []
    for rd in run_dirs:
        p = Path(rd).resolve()
        for sub in (p / "exports", p / "converted", p):
            if sub.is_dir() and sub not in search_roots:
                search_roots.append(sub)
    if artifacts_dir:
        ap_dir = Path(artifacts_dir).resolve()
        if ap_dir.is_dir() and ap_dir not in search_roots:
            search_roots.append(ap_dir)

    for root in search_roots:
        # 1. KB curation keep/drop decisions
        for kb_name in ("kb_curation_episodes.jsonl", "kb_curation_rows.jsonl"):
            for rec in _iter_jsonl_safe(root / kb_name):
                if _decision_record_excluded(rec, excl, allow_missing_split=True):
                    counts["dropped_excluded"] += 1
                    continue
                text = str(rec.get("text") or "").strip()
                if not text:
                    continue
                action = str(rec.get("action") or "ADD").strip().upper()
                raw_lift = rec.get("observedLift", rec.get("observed_lift"))
                lift = float(raw_lift) if isinstance(raw_lift, (int, float)) and not isinstance(raw_lift, bool) else 0.0
                if action in ("RETIRE", "DROP", "PRUNE") or lift < 0.0:
                    label = 1  # drop
                else:
                    label = 0  # keep
                scope = str(rec.get("scope") or f"domain:{rec.get('domain') or 'software-engineering'}")
                rid = str(rec.get("recordId") or rec.get("record_id") or hashlib.sha256(text.encode("utf-8")).hexdigest()[:12])
                tid = str(rec.get("taskId") or rec.get("task_id") or ((rec.get("taskIds") or rec.get("task_ids") or [""])[0]))
                sg = str(rec.get("sourceGroup") or rec.get("source_group") or tid or rid)
                uses = int(rec.get("uses") or 0)
                reason = str(rec.get("reason") or "").strip()
                user_prompt = (
                    f"Scope: {scope}\n"
                    f"Observed uses: {uses}\n"
                    f"Candidate action context: {action}\n"
                    + (f"Evidence summary: {reason[:400]}\n" if reason else "")
                    + f"Lesson text:\n{text[:1500]}\n\n"
                    "Should this lesson be kept in the active Knowledge Base or dropped?"
                )
                _add_row(
                    f"kb:{scope}:{rid}:{label}",
                    "kb_curation",
                    {
                        "schema": "natlang.decision-row/1",
                        "decision_kind": "kb_curation",
                        "split": "train",
                        "task_id": tid or rid,
                        "source_group": sg,
                        "scope": scope,
                        "messages": [
                            {
                                "role": "system",
                                "content": "Decide whether to keep or drop a candidate Knowledge Base lesson.",
                            },
                            {"role": "user", "content": user_prompt},
                        ],
                        "options": ["keep", "drop"],
                        "label": label,
                    },
                )

        # 2. Adaptation admit/reject decisions
        for adapt_name in ("adaptation_meta_rows.jsonl", "adaptation_episodes.jsonl"):
            for rec in _iter_jsonl_safe(root / adapt_name):
                if _decision_record_excluded(rec, excl, allow_missing_split=False):
                    counts["dropped_excluded"] += 1
                    continue
                if "admitted" not in rec:
                    continue
                admitted = bool(rec.get("admitted"))
                label = 0 if admitted else 1
                tid = str(rec.get("task_id") or rec.get("taskId") or "").strip()
                sg = str(rec.get("source_group") or rec.get("sourceGroup") or tid).strip()
                method = str(rec.get("method") or "unknown")
                target_comp = str(rec.get("target_component") or rec.get("targetComponent") or "")
                before_p = bool(rec.get("before_passed", rec.get("beforePassed", False)))
                after_p = bool(rec.get("after_passed", rec.get("afterPassed", False)))
                before_s = float(rec.get("beforeScore", 0.0) or 0.0)
                after_s = float(rec.get("afterScore", 0.0) or 0.0)
                score_delta = rec.get("score_delta")
                if score_delta is None:
                    score_delta = round(after_s - before_s, 4)
                after_aid = str(rec.get("after_attempt_id") or rec.get("afterAttemptId") or len(rows))
                user_prompt = (
                    f"Domain: {rec.get('domain') or 'software-engineering'}\n"
                    f"Task family: {rec.get('task_family') or rec.get('taskFamily') or 'general'}\n"
                    f"Adaptation method: {method}\n"
                    f"Target component: {target_comp}\n"
                    f"Before passed: {before_p}, After passed: {after_p}, Score delta: {score_delta}\n\n"
                    "Should this domain adaptation be admitted or rejected?"
                )
                _add_row(
                    f"adapt:{tid}:{after_aid}:{method}:{target_comp}",
                    "adaptation_admit",
                    {
                        "schema": "natlang.decision-row/1",
                        "decision_kind": "adaptation_admit",
                        "split": "train",
                        "task_id": tid or after_aid,
                        "source_group": sg or tid or after_aid,
                        "messages": [
                            {
                                "role": "system",
                                "content": "Decide whether a proposed domain adaptation should be admitted or rejected.",
                            },
                            {"role": "user", "content": user_prompt},
                        ],
                        "options": ["admit", "reject"],
                        "label": label,
                    },
                )

        # 3. Verified executor pass/retry routing decisions
        for exec_name in ("executor_trajectories.jsonl", "executor_rollouts.jsonl"):
            for rec in _iter_jsonl_safe(root / exec_name):
                if _decision_record_excluded(rec, excl, allow_missing_split=False):
                    counts["dropped_excluded"] += 1
                    continue
                if "passed" not in rec:
                    continue
                tid = str(rec.get("task_id") or rec.get("taskId") or "").strip()
                sg = str(rec.get("source_group") or rec.get("sourceGroup") or tid).strip()
                aid = str(rec.get("episode_id") or rec.get("attemptId") or "").strip()
                if not tid:
                    continue
                passed = bool(rec.get("passed")) and not bool(rec.get("criticalFailure") or rec.get("critical_failure"))
                label = 0 if passed else 1
                pkgs = [str(p) for p in (rec.get("mounted_packages") or rec.get("mountedPackages") or ()) if p]
                prompt_snippet = str(rec.get("prompt") or "").strip()
                if not prompt_snippet:
                    for t in rec.get("turns") or ():
                        if isinstance(t, dict):
                            for m in t.get("messages") or ():
                                if isinstance(m, dict) and m.get("role") == "user" and isinstance(m.get("content"), str):
                                    prompt_snippet = m["content"].strip()
                                    break
                        if prompt_snippet:
                            break
                vs = str(rec.get("verifier_summary") or rec.get("verifierSummary") or "").strip()
                if not (prompt_snippet or vs):
                    continue
                user_prompt = (
                    f"Domain: {rec.get('domain') or 'software-engineering'}\n"
                    f"Mounted packages: {', '.join(pkgs) if pkgs else 'none'}\n"
                    + (f"Task summary:\n{prompt_snippet[:800]}\n" if prompt_snippet else "")
                    + (f"Verifier summary:\n{vs[:600]}\n" if vs else "")
                    + "\nRoute this execution attempt: did it pass verification or does it require a retry?"
                )
                _add_row(
                    f"exec:{tid}:{aid or len(rows)}",
                    "executor_routing",
                    {
                        "schema": "natlang.decision-row/1",
                        "decision_kind": "executor_routing",
                        "split": "train",
                        "task_id": tid,
                        "source_group": sg or tid,
                        "messages": [
                            {
                                "role": "system",
                                "content": "Decide whether an execution attempt passed verification or needs retry/repair.",
                            },
                            {"role": "user", "content": user_prompt},
                        ],
                        "options": ["pass", "retry"],
                        "label": label,
                    },
                )

    dest_str: str | None = None
    if out_path is not None:
        dest = Path(out_path).resolve()
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(f".{dest.name}.{os.getpid()}.tmp")
        with tmp.open("w", encoding="utf-8", newline="\n") as fh:
            for row in rows:
                fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        os.replace(tmp, dest)
        dest_str = str(dest)

    return {
        "rows": len(rows),
        "counts": counts,
        "out_path": dest_str,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Build LFM3 exp0_sft chains from converted evolve runs.")
    ap.add_argument("--base", required=True, help="HF LFM3 base model directory (for tokenizer)")
    ap.add_argument("--run-dir", action="append", default=[], help="Converted evolve run dir (repeatable)")
    ap.add_argument("--artifacts-dir", default="", help="evolve_adaptation_pipeline output dir")
    ap.add_argument("--manifest", action="append", default=[], help="Held-out manifest.json path")
    ap.add_argument("--exclusions", action="append", default=[], help="Extra exclusions.json path")
    ap.add_argument("--out-dir", required=True, help="Output dir for chains_train.pkl & chains_val.pkl")
    ap.add_argument("--max-len", type=int, default=24576, help="Max chain length in tokens")
    ap.add_argument("--val-mod", type=int, default=20, help="1/val_mod source groups go to val (default 5%%)")
    ap.add_argument(
        "--include-on-policy-failures",
        action="store_true",
        default=False,
        help="Keep failed executor rollouts marked on_policy_only=True for pure Tinker top-K KL distillation (zero hard CE).",
    )
    ap.add_argument(
        "--max-masked-malformed-turns",
        type=int,
        default=3,
        help="Loss-mask up to N non-final recoverable malformed tool turns in passing episodes (INTELLECT-4 Sec. 3.2.1; 0 disables).",
    )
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
        "lfm3_on_policy_failure_eps": 0,
        "inkling_exec_eps": 0,
        "opsd_repair_eps": 0,
        "librarian_eps": 0,
        "dropped_excluded": 0,
        "dropped_failed": 0,
        "dropped_empty": 0,
        "dropped_malformed": 0,
        "masked_malformed_turns": 0,
    }

    def _ingest_file(path: Path, kind: str, round_name: str) -> None:
        if not path.is_file():
            gz = Path(f"{path}.gz")
            if gz.is_file():
                path = gz
            else:
                return
        fh = gzip.open(path, "rt", encoding="utf-8") if path.suffix == ".gz" else path.open("r", encoding="utf-8")
        with fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                is_on_policy_failure = False
                if kind in ("exec", "repair") and not rec.get("passed"):
                    if kind == "exec" and args.include_on_policy_failures:
                        is_on_policy_failure = True
                        rec = {**rec, "on_policy_only": True}
                    else:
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
                    max_masked_malformed_turns=(
                        0 if is_on_policy_failure else max(0, int(args.max_masked_malformed_turns))
                    ),
                    mask_stats=stats,
                )
                if not rows:
                    stats["dropped_empty"] += 1
                    continue
                ep = {"task_id": task_id or ep_id, "round": round_name, "rows": rows}
                if is_on_policy_failure:
                    ep["on_policy_only"] = True
                bucket = int(hashlib.blake2b(sg.encode("utf-8"), digest_size=2).hexdigest(), 16) % max(2, args.val_mod)
                if bucket == 0:
                    val_eps.append(ep)
                else:
                    train_eps.append(ep)
                if is_on_policy_failure:
                    stats["lfm3_on_policy_failure_eps"] += 1
                elif kind == "exec":
                    stats["lfm3_exec_eps" if is_lfm3 else "inkling_exec_eps"] += 1
                elif kind == "repair":
                    stats["opsd_repair_eps"] += 1
                else:
                    stats["librarian_eps"] += 1

    for rdir_s in args.run_dir:
        rdir = Path(rdir_s)
        conv = rdir / "converted" if (rdir / "converted").is_dir() else rdir
        _ingest_file(conv / "executor_rollouts.jsonl", "exec", rdir.name)
        _ingest_file(conv / "executor_teacher_distill_traces.jsonl", "exec", f"{rdir.name}:teacher")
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
    decision_out = out_dir / "decision-rows.jsonl"
    decision_summary = harvest_evolve_decision_rows(
        args.run_dir,
        artifacts_dir=args.artifacts_dir or None,
        excluded=excluded,
        out_path=decision_out,
    )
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
        "decision_rows": decision_summary["rows"],
        "decision_rows_counts": decision_summary["counts"],
        "decision_rows_path": str(decision_out),
    }
    with (out_dir / "chains_train.pkl").open("wb") as fh:
        pickle.dump({"chains": train_chains, "meta": meta}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    with (out_dir / "chains_val.pkl").open("wb") as fh:
        pickle.dump({"chains": val_chains, "meta": meta}, fh, protocol=pickle.HIGHEST_PROTOCOL)
    (out_dir / "summary.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
