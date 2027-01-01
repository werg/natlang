#!/usr/bin/env python3
"""Cluster-Level Frontier Architect & Cross-Task Lift Gate for NatLang Living Domains.

Replaces reactive 1-task prose band-aids with real cross-task engineering:
  1. ``cluster-failures`` groups failed episodes across multi-task evolve runs into structural
     failure clusters (``raw_bash_no_eval``, ``high_turn_loop_or_rot``,
     ``premature_unverified_return``, ``sql_quoting_or_execution_error``,
     ``wrong_contract_or_edge_case``).
  2. ``propose-and-gate`` hands a frontier Architect (e.g. ``Qwen/Qwen3.5-397B-A17B`` on ``:18711``)
     an entire cluster autopsy + 3-5 representative failed traces + current package files, enforces
     fail-closed held-out exclusion hygiene, validates with ``natlang check``, and admits edits
     ONLY when they flip >= ``min_flips`` (default 2) distinct failing tasks with 0 regressions
     on passing guard tasks.
"""
from __future__ import annotations

import argparse
import collections
from dataclasses import asdict, dataclass
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from typing import Any, Iterable, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
for extra in (REPO_ROOT / "training" / "neuralese", REPO_ROOT / "scripts" / "neuralese_data", REPO_ROOT):
    s = str(extra)
    if s not in sys.path:
        sys.path.insert(0, s)

from natlang_neuralese.common.domain_copy import copy_domain_for_ephemeral_run

SQL_ERR_RE = re.compile(
    r"(?:sqlite3|no such column|no such table|syntax error near|operationalerror|ambiguous column|misuse of aggregate|near \"|near ')",
    re.IGNORECASE,
)
FORBIDDEN_TASK_HACK_RE = re.compile(
    r"(?:\b(?:BRIEF\.md|corpus/index\.json|problem\.md|min_operations_to_permutation)\b|\b(?:bird_dev_|oolong_test_|le_nda_holdout|bcb_hard_|tb21_|aider_polyglot_))"
)


@dataclass(frozen=True)
class FailedEpisodeRecord:
    task_id: str
    domain: str
    source_group: str
    cluster: str
    turns: int
    tokens: int
    eval_calls: int
    bash_calls: int
    outcome: str
    verifier_summary: str
    action_trace: str
    mounted_packages: tuple[str, ...] = ()


@dataclass(frozen=True)
class CrossTaskGateResult:
    admitted: bool
    reason: str
    check_ok: bool
    cluster_before_passed: int
    cluster_after_passed: int
    cluster_flips: int
    guard_before_passed: int
    guard_after_passed: int
    regressions: int
    flipped_task_ids: tuple[str, ...]
    regressed_task_ids: tuple[str, ...]


def classify_failure_cluster(
    *,
    turns: int,
    eval_calls: int,
    bash_calls: int,
    outcome: str,
    verifier_summary: str,
    action_trace: str,
) -> str:
    """Assign a failed episode to one of 5 structural, domain-general failure clusters."""
    combined_text = f"{verifier_summary}\n{action_trace}"
    out_low = (outcome or "").strip().lower()
    if SQL_ERR_RE.search(combined_text) and ("sql" in combined_text.lower() or "sqlite" in combined_text.lower()):
        return "sql_quoting_or_execution_error"
    if turns >= 18 or out_low in {"quiesced", "timeout", "loop_breaker"} or "loop detected" in combined_text.lower():
        return "high_turn_loop_or_rot"
    if eval_calls == 0 and bash_calls >= 5:
        return "raw_bash_no_eval"
    if turns <= 6 and out_low in {"done", "completed", ""}:
        return "premature_unverified_return"
    return "wrong_contract_or_edge_case"


def evaluate_cross_task_lift_gate(
    *,
    check_ok: bool,
    cluster_before: Mapping[str, bool],
    cluster_after: Mapping[str, bool],
    guard_before: Mapping[str, bool],
    guard_after: Mapping[str, bool],
    min_flips: int = 2,
) -> CrossTaskGateResult:
    """Strict multi-task admission policy: requires natlang check OK, >= min_flips FAIL->PASS flips, and 0 regressions."""
    flipped = tuple(
        sorted(tid for tid, prev in cluster_before.items() if (not prev) and bool(cluster_after.get(tid, False)))
    )
    regressed_cluster = [
        tid for tid, prev in cluster_before.items() if prev and not bool(cluster_after.get(tid, False))
    ]
    regressed_guard = [
        tid for tid, prev in guard_before.items() if prev and not bool(guard_after.get(tid, False))
    ]
    regressed = tuple(sorted(set(regressed_cluster) | set(regressed_guard)))

    c_before = sum(1 for v in cluster_before.values() if v)
    c_after = sum(1 for tid in cluster_before if bool(cluster_after.get(tid, False)))
    g_before = sum(1 for v in guard_before.values() if v)
    g_after = sum(1 for tid in guard_before if bool(guard_after.get(tid, False)))

    if not check_ok:
        admitted = False
        reason = "rejected: natlang check failed"
    elif len(regressed) > 0:
        admitted = False
        reason = f"rejected: {len(regressed)} regression(s) ({', '.join(regressed[:5])})"
    elif len(flipped) < max(1, int(min_flips)):
        admitted = False
        reason = f"rejected: only {len(flipped)} cluster flip(s) (need >= {int(min_flips)})"
    else:
        admitted = True
        reason = f"admitted: +{len(flipped)} cluster flips ({', '.join(flipped[:5])}) with 0 regressions"

    return CrossTaskGateResult(
        admitted=admitted,
        reason=reason,
        check_ok=check_ok,
        cluster_before_passed=c_before,
        cluster_after_passed=c_after,
        cluster_flips=len(flipped),
        guard_before_passed=g_before,
        guard_after_passed=g_after,
        regressions=len(regressed),
        flipped_task_ids=flipped,
        regressed_task_ids=regressed,
    )


def load_exclusion_sets(
    exclusions_paths: Sequence[Path] = (),
    manifest_paths: Sequence[Path] = (),
) -> tuple[set[str], set[str]]:
    """Fail-closed loader for excluded task IDs and source groups."""
    excluded_ids: set[str] = set()
    excluded_groups: set[str] = set()
    for p in exclusions_paths:
        if not p.is_file():
            continue
        raw = json.loads(p.read_text(encoding="utf-8"))
        for key in ("taskIds", "task_ids", "excludedTaskIds", "excluded_task_ids"):
            for item in raw.get(key) or ():
                if item:
                    excluded_ids.add(str(item))
        for key in ("sourceGroups", "source_groups", "excludedSourceGroups", "excluded_source_groups"):
            for item in raw.get(key) or ():
                if item:
                    excluded_groups.add(str(item))
    for mp in manifest_paths:
        if not mp.is_file():
            continue
        raw = json.loads(mp.read_text(encoding="utf-8"))
        tasks = raw.get("tasks") if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        for t in tasks or ():
            if not isinstance(t, dict):
                continue
            tid = str(t.get("id") or t.get("taskId") or t.get("task_id") or "").strip()
            sg = str(t.get("sourceGroup") or t.get("source_group") or "").strip()
            if tid:
                excluded_ids.add(tid)
            if sg:
                excluded_groups.add(sg)
    return excluded_ids, excluded_groups


def filter_train_only_tasks(
    tasks: Sequence[Mapping[str, Any]],
    excluded_ids: set[str],
    excluded_groups: set[str],
) -> tuple[list[dict[str, Any]], int]:
    """Drop any held-out / excluded task fail-closed."""
    kept: list[dict[str, Any]] = []
    dropped = 0
    for t in tasks:
        tid = str(t.get("id") or t.get("taskId") or "").strip()
        sg = str(t.get("sourceGroup") or t.get("source_group") or "").strip()
        split = str(t.get("split") or "train").strip().lower()
        if not tid or tid in excluded_ids or (sg and sg in excluded_groups) or split not in {"train", ""}:
            dropped += 1
            continue
        kept.append(dict(t))
    return kept, dropped


def _iter_jsonl(path: Path) -> Iterable[dict[str, Any]]:
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict):
                    yield obj
            except Exception:
                continue


def _summarize_actions(row: Mapping[str, Any]) -> tuple[int, int, str]:
    eval_calls = 0
    bash_calls = 0
    snippets: list[str] = []
    actions = row.get("actions")
    if isinstance(actions, list) and actions:
        for act in actions:
            if not isinstance(act, dict):
                continue
            tool = str(act.get("tool") or act.get("name") or "")
            if tool == "eval":
                eval_calls += 1
            elif tool in {"bash", "env.exec"}:
                bash_calls += 1
            if len(snippets) < 12:
                arg_s = str(act.get("args") or act.get("input") or "")[:90].replace("\n", " ")
                snippets.append(f"{tool}({arg_s})")
    else:
        turns = row.get("turns") or row.get("trajectory") or []
        if isinstance(turns, list):
            for t in turns:
                if not isinstance(t, dict):
                    continue
                target = t.get("target") or t.get("assistant") or t.get("assistant_message") or {}
                if not isinstance(target, dict):
                    continue
                for tc in target.get("tool_calls") or target.get("calls") or ():
                    if not isinstance(tc, dict):
                        continue
                    fn = tc.get("function") if isinstance(tc.get("function"), dict) else {}
                    name = str(fn.get("name") or tc.get("tool") or tc.get("name") or "")
                    if name == "eval":
                        eval_calls += 1
                    elif name in {"bash", "env.exec"}:
                        bash_calls += 1
                    if len(snippets) < 12:
                        arg_s = str(fn.get("arguments") or tc.get("arguments") or tc.get("args") or "")[:90].replace("\n", " ")
                        snippets.append(f"{name}({arg_s})")
    return eval_calls, bash_calls, " -> ".join(snippets)


def collect_failed_episodes(run_dirs: Sequence[Path]) -> list[FailedEpisodeRecord]:
    """Extract and classify failed episodes across one or more completed evolve run directories."""
    records: list[FailedEpisodeRecord] = []
    seen_keys: set[tuple[str, str]] = set()

    for root in run_dirs:
        if not root.exists():
            continue
        candidate_files: list[Path] = []
        for pattern in (
            "converted/executor_rollouts.jsonl.gz",
            "converted/executor_rollouts.jsonl",
            "exports/executor_trajectories.jsonl",
            "*/exports/executor_trajectories.jsonl",
            "*/*/exports/executor_trajectories.jsonl",
        ):
            candidate_files.extend(sorted(root.glob(pattern)))

        for fp in candidate_files:
            for row in _iter_jsonl(fp):
                passed = bool(
                    row.get("passed")
                    if "passed" in row
                    else row.get("finalPassed", row.get("verifierPassed", False))
                )
                if passed:
                    continue
                tid = str(row.get("task_id") or row.get("taskId") or "").strip()
                if not tid:
                    continue
                dom = str(row.get("domain") or "software-engineering").strip()
                if (dom, tid) in seen_keys:
                    continue
                seen_keys.add((dom, tid))
                eval_calls, bash_calls, trace_str = _summarize_actions(row)
                turns = int(row.get("turns_count") or row.get("model_calls") or len(row.get("turns") or ()) or 0)
                tokens = int(row.get("total_tokens") or row.get("tokens") or 0)
                outcome = str(row.get("outcome") or ("timeout" if row.get("timed_out") else "done"))
                v_sum = str(row.get("verifier_summary") or row.get("verifierSummary") or row.get("failure_mode") or "")[:300]
                mounted = tuple(str(x) for x in (row.get("mounted_packages") or row.get("mountedPackages") or ()) if x)
                cluster = classify_failure_cluster(
                    turns=turns,
                    eval_calls=eval_calls,
                    bash_calls=bash_calls,
                    outcome=outcome,
                    verifier_summary=v_sum,
                    action_trace=trace_str,
                )
                records.append(
                    FailedEpisodeRecord(
                        task_id=tid,
                        domain=dom,
                        source_group=str(row.get("source_group") or row.get("sourceGroup") or ""),
                        cluster=cluster,
                        turns=turns,
                        tokens=tokens,
                        eval_calls=eval_calls,
                        bash_calls=bash_calls,
                        outcome=outcome,
                        verifier_summary=v_sum,
                        action_trace=trace_str,
                        mounted_packages=mounted,
                    )
                )

        # Fallback: scan run_report.json files (e.g., from eval arms)
        for rep_path in sorted(root.rglob("run_report.json")):
            try:
                rep = json.loads(rep_path.read_text(encoding="utf-8"))
            except Exception:
                continue
            call_map: dict[str, tuple[int, int, str, int]] = {}
            db_path = rep_path.parent / "calls" / "calls.sqlite"
            if db_path.is_file():
                try:
                    con = sqlite3.connect(str(db_path))
                    for idx, (reqs, evs, out, tin, tout) in enumerate(
                        con.execute(
                            "SELECT model_requests, evals, outcome, tokens_in, tokens_out FROM calls WHERE parent_call_id IS NULL ORDER BY rowid ASC"
                        ).fetchall()
                    ):
                        call_map[str(idx)] = (int(reqs or 0), int(evs or 0), str(out or "done"), int(tin or 0) + int(tout or 0))
                    con.close()
                except Exception:
                    pass
            for idx, r in enumerate(rep.get("results") or ()):
                if bool(r.get("finalPassed", r.get("passed", False))):
                    continue
                tid = str(r.get("taskId") or r.get("id") or "").strip()
                dom = str(r.get("domain") or "software-engineering").strip()
                if not tid or (dom, tid) in seen_keys:
                    continue
                seen_keys.add((dom, tid))
                reqs, evs, out, toks = call_map.get(str(idx), (0, 0, "done", 0))
                costs = r.get("costs") or {}
                turns = int(costs.get("initialTurns") or reqs or 0)
                tokens = int(costs.get("initialTokens") or toks or 0)
                v_sum = str(r.get("verifierSummary") or r.get("error") or "")[:300]
                cluster = classify_failure_cluster(
                    turns=turns,
                    eval_calls=evs,
                    bash_calls=max(0, turns - evs),
                    outcome=out,
                    verifier_summary=v_sum,
                    action_trace="",
                )
                records.append(
                    FailedEpisodeRecord(
                        task_id=tid,
                        domain=dom,
                        source_group=str(r.get("sourceGroup") or ""),
                        cluster=cluster,
                        turns=turns,
                        tokens=tokens,
                        eval_calls=evs,
                        bash_calls=max(0, turns - evs),
                        outcome=out,
                        verifier_summary=v_sum,
                        action_trace="",
                        mounted_packages=tuple(str(x) for x in (r.get("mountedPackages") or ()) if x),
                    )
                )
    return records


def build_cluster_autopsy(records: Sequence[FailedEpisodeRecord]) -> dict[str, Any]:
    """Aggregate failed episodes by (domain, cluster) ranked by count & wasted tokens."""
    grouped: dict[tuple[str, str], list[FailedEpisodeRecord]] = collections.defaultdict(list)
    for rec in records:
        grouped[(rec.domain, rec.cluster)].append(rec)

    clusters_out: list[dict[str, Any]] = []
    for (dom, cname), items in sorted(
        grouped.items(),
        key=lambda kv: (-len(kv[1]), -sum(x.tokens for x in kv[1])),
    ):
        total_toks = sum(x.tokens for x in items)
        avg_turns = round(sum(x.turns for x in items) / max(1, len(items)), 1)
        avg_evals = round(sum(x.eval_calls for x in items) / max(1, len(items)), 2)
        pkg_counts = collections.Counter(p for x in items for p in x.mounted_packages)
        clusters_out.append(
            {
                "domain": dom,
                "cluster": cname,
                "count": len(items),
                "total_tokens": total_toks,
                "mean_turns": avg_turns,
                "mean_eval_calls": avg_evals,
                "top_packages": [p for p, _ in pkg_counts.most_common(5)],
                "sample_task_ids": [x.task_id for x in items[:8]],
                "representatives": [asdict(x) for x in items[:5]],
            }
        )
    return {
        "schema": "natlang.cluster-failure-autopsy/v1",
        "total_failed_episodes": len(records),
        "clusters": clusters_out,
    }


def render_autopsy_markdown(autopsy: Mapping[str, Any]) -> str:
    lines = [
        "# Evolve Cluster-Level Failure Autopsy",
        "",
        f"- Total failed episodes analyzed: **{autopsy.get('total_failed_episodes', 0)}**",
        "",
        "| Domain | Structural Cluster | Count | Mean Turns | Mean `eval` | Top Mounted Packages | Sample Tasks |",
        "|---|---|---:|---:|---:|---|---|",
    ]
    for c in autopsy.get("clusters") or ():
        pkgs = ", ".join(c.get("top_packages") or ()) or "-"
        tids = ", ".join((c.get("sample_task_ids") or ())[:3])
        lines.append(
            f"| `{c['domain']}` | `{c['cluster']}` | {c['count']} | {c['mean_turns']:.1f} | {c['mean_eval_calls']:.2f} | {pkgs} | {tids} |"
        )
    lines.append("")
    return "\n".join(lines)


def validate_proposed_domain_edits(edits: Sequence[Mapping[str, Any]]) -> list[str]:
    """Fail-closed hygiene check on frontier-proposed domain file edits."""
    errors: list[str] = []
    if not edits:
        return ["No file edits proposed."]
    for ed in edits:
        rel = str(ed.get("path") or "").strip().replace("\\", "/")
        content = str(ed.get("content") or "")
        if not rel or rel.startswith("/") or ".." in rel.split("/"):
            errors.append(f"Unsafe relative path: {rel!r}")
            continue
        if not (rel.startswith("packages/") or rel.startswith("kernel/")):
            errors.append(f"Edit path must stay inside packages/ or kernel/: {rel}")
        if not (rel.endswith(".ts") or rel.endswith(".nl") or rel.endswith("SKILL.md")):
            errors.append(f"Unsupported file type for cluster architect: {rel}")
        if rel.endswith("SKILL.md") and len(content) > 4500:
            errors.append(f"SKILL.md exceeds 4500 char cap ({len(content)} chars): {rel}")
        if FORBIDDEN_TASK_HACK_RE.search(content):
            errors.append(f"Edit contains forbidden benchmark/task-specific identifier: {rel}")
    return errors


def _resolve_api_key(env_name: str, key_file_stem: str | None = None) -> str:
    if not env_name or env_name.lower() == "local":
        return "local"
    val = os.environ.get(env_name, "").strip()
    if val:
        return val
    cfg_dir = Path.home() / ".config" / "natlang"
    stems = [key_file_stem] if key_file_stem else []
    low = env_name.lower()
    if "nvidia" in low:
        stems.append("nvidia")
    elif "gemini" in low:
        stems.append("gemini")
    elif "openrouter" in low:
        stems.append("openrouter")
    elif "zai" in low:
        stems.append("zai")
    for stem in stems:
        if not stem:
            continue
        p = cfg_dir / f"{stem}.env"
        if p.is_file():
            for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
                k, _, v = line.partition("=")
                if k.strip().removeprefix("export ").strip() == env_name:
                    found = v.strip().strip('"').strip("'")
                    if found:
                        return found
    raise RuntimeError(f"Missing API key env {env_name!r} (checked env and ~/.config/natlang/*.env)")


def parse_architect_proposal_response(content: str) -> dict[str, Any]:
    """Parse either structured `<FILE path="...">...</FILE>` blocks (immune to TS backslash escaping) or JSON."""
    raw = str(content or "").strip()
    file_matches = list(re.finditer(r'<FILE\s+path=["\']([^"\']+)["\']\s*>\r?\n?([\s\S]*?)</FILE>', raw))
    if file_matches:
        rat_m = re.search(r"<RATIONALE>([\s\S]*?)</RATIONALE>", raw)
        rationale = rat_m.group(1).strip() if rat_m else raw[: file_matches[0].start()].strip()
        edits: list[dict[str, str]] = []
        for m in file_matches:
            body = m.group(2)
            # Strip optional outer ```ts / ``` markdown fences if model wrapped the file body
            fence = re.match(r"^\s*```[A-Za-z0-9_-]*\r?\n([\s\S]*?)\r?\n```\s*$", body)
            if fence:
                body = fence.group(1)
            edits.append({"path": m.group(1).strip(), "content": body.strip("\r\n") + "\n"})
        return {"rationale": rationale, "edits": edits}

    json_txt = raw
    if "```" in json_txt:
        m = re.search(r"```(?:json)?\s*(\{[\s\S]*\})\s*```", json_txt)
        if m:
            json_txt = m.group(1)
    else:
        start = json_txt.find("{")
        end = json_txt.rfind("}")
        if start >= 0 and end > start:
            json_txt = json_txt[start : end + 1]
    return json.loads(json_txt)


def _call_frontier_architect_proposal(
    *,
    endpoint: str,
    model: str,
    domain: str,
    cluster_entry: Mapping[str, Any],
    package_snapshots: Mapping[str, str],
    api_key: str = "local",
    timeout_s: float = 180.0,
) -> dict[str, Any]:
    """Ask the Frontier Architect (e.g. free NVIDIA NIM Nemotron-3-Ultra-550B) for a cross-task NL-first edit plan."""
    sys_prompt = (
        "You are a Frontier Systems Architect evolving a NatLang-native living domain codebase for a local executor.\n"
        "Core rule: Policy, workflows, planning, triage, and verification are natural language (.nl); exact external mechanics are crisp (.ts).\n"
        "You are given an AGGREGATED FAILURE CLUSTER across multiple tasks (never optimize for a single task).\n"
        "Design ONE focused, domain-general, executable improvement — strongly preferring:\n"
        "  1. Creating or strengthening a typed `.nl` callable folder (`packages/<pkg>/<name>.nl` + optional `<name>/<step>.{nl,ts}`) with numbered steps over named data so small local models call it directly and compiled weights / in-model lattice memory can attach to it.\n"
        "  2. Adding or strengthening a minimal crisp TypeScript helper (`packages/<pkg>/*.ts` or `preFlight.ts`) ONLY where exact deterministic mechanics or outside-world plumbing requires it.\n"
        "  3. Tightening a compact `SKILL.md` (<=4500 chars) ONLY to surface the new `.nl` procedure or mechanic.\n"
        "STRICT RULES:\n"
        "- NEVER write task-specific answers, single-puzzle solvers, or benchmark filenames.\n"
        "- For any `.nl` file, include valid YAML frontmatter (`description`, `args`, `returns`) and clear numbered steps.\n"
        "- For any `.ts` file, keep TypeScript strictly typed (NodeNext ESM relative imports MUST end with `.js`; no external npm imports).\n"
        "- Output your response using EXACTLY these XML tags (no JSON escaping needed):\n"
        "  <RATIONALE>concise explanation of the cross-task root cause and NatLang-native fix</RATIONALE>\n"
        '  <FILE path="packages/<pkg>/<file>">\n'
        "  ...complete file contents...\n"
        "  </FILE>\n"
    )
    snap_blocks = []
    for rel, txt in list(package_snapshots.items())[:6]:
        snap_blocks.append(f"### FILE: {rel}\n```\n{txt[:4000]}\n```")
    user_prompt = (
        f"Target domain: `{domain}`\n"
        f"Failure cluster: `{cluster_entry['cluster']}` ({cluster_entry['count']} failed episodes, "
        f"mean_turns={cluster_entry['mean_turns']}, mean_eval_calls={cluster_entry['mean_eval_calls']})\n"
        f"Top mounted packages: {cluster_entry.get('top_packages')}\n\n"
        f"Representative failed episodes:\n{json.dumps(cluster_entry.get('representatives', [])[:5], indent=2)}\n\n"
        f"Current package files:\n" + "\n\n".join(snap_blocks)
    )
    payload = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": 16384,
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    req = urllib.request.Request(
        f"{endpoint.rstrip('/')}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "natlang-cluster-architect/1",
        },
        method="POST",
    )
    body = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as err:
            if err.code != 429 or attempt >= 4:
                raise
            time.sleep([4, 8, 15, 25][attempt])
    assert body is not None
    content = str(((body.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
    return parse_architect_proposal_response(content)


def _node_bin() -> str:
    dev_nodes = sorted(Path.home().glob(".local/share/natlang-dev/node-v24*/bin/node"))
    return str(dev_nodes[-1]) if dev_nodes else (shutil.which("node") or "node")


def _run_natlang_check(domain_dir: Path) -> tuple[bool, str]:
    cmd = [_node_bin(), str(REPO_ROOT / "ts-host/dist/cli/main.js"), "check", str(domain_dir)]
    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), capture_output=True, text=True, timeout=120)
    return proc.returncode == 0, (proc.stdout + "\n" + proc.stderr).strip()[:1500]


def _run_frozen_evolve_eval(
    *,
    domain_dir: Path,
    tasks: Sequence[Mapping[str, Any]],
    executor_server: str,
    executor_model: str,
    exclusions_path: Path,
    work_dir: Path,
    max_seconds: int = 240,
) -> dict[str, bool]:
    work_dir.mkdir(parents=True, exist_ok=True)
    tasks_file = work_dir / "tasks.json"
    tasks_file.write_text(json.dumps(list(tasks), indent=2) + "\n", encoding="utf-8")
    out_dir = work_dir / "exports"
    calls_dir = work_dir / "calls"
    out_dir.mkdir(exist_ok=True)
    calls_dir.mkdir(exist_ok=True)
    env = dict(os.environ)
    env["NATLANG_SERVER"] = executor_server
    env["NATLANG_MODEL"] = executor_model
    env["NATLANG_API_KEY"] = "local"
    env.setdefault("NATLANG_LATTICE_KB_URL", "http://127.0.0.1:8765")
    cmd = [
        _node_bin(),
        str(REPO_ROOT / "ts-host/dist/cli/main.js"),
        "evolve",
        "run",
        str(domain_dir),
        "--tasks",
        str(tasks_file),
        "--no-architect",
        "--executor-temperature",
        "0.0",
        "--sandbox",
        "docker",
        "--image",
        "natlang-swe-py312:v4",
        "--max-seconds",
        str(max_seconds),
        "--exclusions",
        str(exclusions_path),
        "--call-store",
        str(calls_dir),
        "--out",
        str(out_dir),
        "--json",
    ]
    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), env=env, capture_output=True, text=True, timeout=max(300, max_seconds * len(tasks) + 120))
    outcomes: dict[str, bool] = {}
    # Parse stdout JSON report or exported trajectories
    stdout_txt = proc.stdout.strip()
    if stdout_txt:
        try:
            start = stdout_txt.find("{")
            rep = json.loads(stdout_txt[start:]) if start >= 0 else {}
            for r in rep.get("results") or ():
                tid = str(r.get("taskId") or r.get("id") or "")
                if tid:
                    outcomes[tid] = bool(r.get("finalPassed", r.get("passed", False)))
        except Exception:
            pass
    for fp in sorted(out_dir.glob("*.jsonl")):
        for row in _iter_jsonl(fp):
            tid = str(row.get("task_id") or row.get("taskId") or "")
            if tid and tid not in outcomes:
                outcomes[tid] = bool(row.get("passed", row.get("finalPassed", False)))
    return outcomes


def cmd_cluster_failures(args: argparse.Namespace) -> int:
    records = collect_failed_episodes([Path(p) for p in args.run_dirs])
    autopsy = build_cluster_autopsy(records)
    md = render_autopsy_markdown(autopsy)
    if args.out_dir:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        (out / "cluster_autopsy.json").write_text(json.dumps(autopsy, indent=2) + "\n", encoding="utf-8")
        (out / "cluster_autopsy.md").write_text(md, encoding="utf-8")
    print(md)
    return 0


def cmd_propose_and_gate(args: argparse.Namespace) -> int:
    exclusions_path = Path(args.exclusions)
    excluded_ids, excluded_groups = load_exclusion_sets(
        exclusions_paths=[exclusions_path],
        manifest_paths=[Path(m) for m in (args.held_manifest or ())],
    )
    records = collect_failed_episodes([Path(p) for p in args.run_dirs])
    autopsy = build_cluster_autopsy(records)
    clusters = [
        c for c in autopsy["clusters"]
        if c["domain"] == args.domain and (not args.cluster or c["cluster"] == args.cluster)
    ]
    if not clusters:
        print(json.dumps({"ok": False, "error": f"No matching failure cluster for domain={args.domain} cluster={args.cluster}"}))
        return 1
    target_cluster = clusters[0]

    all_tasks_raw = json.loads(Path(args.tasks).read_text(encoding="utf-8"))
    safe_tasks, dropped = filter_train_only_tasks(all_tasks_raw, excluded_ids, excluded_groups)
    dom_tasks = [t for t in safe_tasks if str(t.get("domain") or "software-engineering") == args.domain]
    by_id = {str(t.get("id") or t.get("taskId")): t for t in dom_tasks}

    fail_ids = [tid for tid in target_cluster["sample_task_ids"] if tid in by_id][: args.cluster_tasks]
    if len(fail_ids) < args.min_flips:
        # Fill with additional train-only domain tasks if sample_task_ids came from other batches
        for t in dom_tasks:
            tid = str(t.get("id") or t.get("taskId"))
            if tid not in fail_ids:
                fail_ids.append(tid)
            if len(fail_ids) >= args.cluster_tasks:
                break
    guard_ids = [tid for tid in by_id if tid not in fail_ids][: args.guard_tasks]
    cluster_tasks = [by_id[tid] for tid in fail_ids]
    guard_tasks = [by_id[tid] for tid in guard_ids]

    domain_root = Path(args.domains_dir) / args.domain
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Snapshot top mounted packages for the Frontier Architect
    pkg_snaps: dict[str, str] = {}
    target_pkgs = target_cluster.get("top_packages") or [
        p.name for p in sorted((domain_root / "packages").iterdir()) if p.is_dir()
    ][:3]
    for pkg in target_pkgs[:3]:
        pdir = domain_root / "packages" / pkg
        if not pdir.is_dir():
            continue
        for fname in ("preFlight.ts", "SKILL.md"):
            f = pdir / fname
            if f.is_file():
                pkg_snaps[f"packages/{pkg}/{fname}"] = f.read_text(encoding="utf-8")
        for tsf in sorted(pdir.glob("*.ts"))[:2]:
            rel = f"packages/{pkg}/{tsf.name}"
            if rel not in pkg_snaps:
                pkg_snaps[rel] = tsf.read_text(encoding="utf-8")

    arch_api_key = _resolve_api_key(args.architect_api_key_env)
    proposal = _call_frontier_architect_proposal(
        endpoint=args.architect_server,
        model=args.architect_model,
        domain=args.domain,
        cluster_entry=target_cluster,
        package_snapshots=pkg_snaps,
        api_key=arch_api_key,
    )
    edits = proposal.get("edits") or []
    hygiene_errs = validate_proposed_domain_edits(edits)
    if hygiene_errs:
        report = {
            "ok": False,
            "domain": args.domain,
            "cluster": target_cluster["cluster"],
            "dropped_excluded_tasks": dropped,
            "proposal_rationale": proposal.get("rationale", ""),
            "hygiene_errors": hygiene_errs,
        }
        (out_dir / "cluster_architect_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 1

    with tempfile.TemporaryDirectory(prefix="cluster_arch_") as tmp:
        cand_dir = Path(tmp) / "candidate_domain"
        copy_domain_for_ephemeral_run(domain_root, cand_dir, include_adaptation=True)
        for ed in edits:
            dest = cand_dir / str(ed["path"]).lstrip("/")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(str(ed["content"]), encoding="utf-8")

        check_ok, check_out = _run_natlang_check(cand_dir)
        if args.dry_run_proposal:
            report = {
                "ok": check_ok,
                "dry_run_proposal": True,
                "domain": args.domain,
                "cluster": target_cluster["cluster"],
                "proposal_rationale": proposal.get("rationale", ""),
                "edited_paths": [ed["path"] for ed in edits],
                "check_ok": check_ok,
                "check_output": check_out,
            }
            (out_dir / "cluster_architect_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
            print(json.dumps(report, indent=2))
            return 0 if check_ok else 1

        base_dir = Path(tmp) / "baseline_domain"
        copy_domain_for_ephemeral_run(domain_root, base_dir, include_adaptation=True)
        cluster_before = _run_frozen_evolve_eval(
            domain_dir=base_dir,
            tasks=cluster_tasks,
            executor_server=args.executor_server,
            executor_model=args.executor_model,
            exclusions_path=exclusions_path,
            work_dir=out_dir / "baseline_cluster",
            max_seconds=args.max_seconds,
        )
        guard_before = _run_frozen_evolve_eval(
            domain_dir=base_dir,
            tasks=guard_tasks,
            executor_server=args.executor_server,
            executor_model=args.executor_model,
            exclusions_path=exclusions_path,
            work_dir=out_dir / "baseline_guard",
            max_seconds=args.max_seconds,
        ) if guard_tasks else {}

        cluster_after = (
            _run_frozen_evolve_eval(
                domain_dir=cand_dir,
                tasks=cluster_tasks,
                executor_server=args.executor_server,
                executor_model=args.executor_model,
                exclusions_path=exclusions_path,
                work_dir=out_dir / "candidate_cluster",
                max_seconds=args.max_seconds,
            )
            if check_ok
            else {tid: False for tid in cluster_before}
        )
        guard_after = (
            _run_frozen_evolve_eval(
                domain_dir=cand_dir,
                tasks=guard_tasks,
                executor_server=args.executor_server,
                executor_model=args.executor_model,
                exclusions_path=exclusions_path,
                work_dir=out_dir / "candidate_guard",
                max_seconds=args.max_seconds,
            )
            if (check_ok and guard_tasks)
            else dict(guard_before)
        )

        gate = evaluate_cross_task_lift_gate(
            check_ok=check_ok,
            cluster_before=cluster_before,
            cluster_after=cluster_after,
            guard_before=guard_before,
            guard_after=guard_after,
            min_flips=args.min_flips,
        )
        applied = False
        if gate.admitted and args.apply:
            for ed in edits:
                dest = domain_root / str(ed["path"]).lstrip("/")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(str(ed["content"]), encoding="utf-8")
            applied = True

        report = {
            "schema": "natlang.cluster-architect-report/v1",
            "domain": args.domain,
            "cluster": target_cluster["cluster"],
            "dropped_excluded_tasks": dropped,
            "proposal_rationale": proposal.get("rationale", ""),
            "edited_paths": [ed["path"] for ed in edits],
            "check_output": check_out,
            "gate": asdict(gate),
            "applied": applied,
        }
        (out_dir / "cluster_architect_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        return 0 if gate.admitted else 2


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Cluster-level Frontier Architect and Cross-Task Lift Gate.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_cl = sub.add_parser("cluster-failures", help="Cluster failed episodes across evolve runs.")
    p_cl.add_argument("--run-dirs", nargs="+", required=True, help="Completed evolve run or eval arm directories.")
    p_cl.add_argument("--out-dir", default=None, help="Optional directory for cluster_autopsy.{json,md}.")

    p_pg = sub.add_parser("propose-and-gate", help="Propose a cluster-level edit via 397B Architect and run cross-task lift gate.")
    p_pg.add_argument("--run-dirs", nargs="+", required=True, help="Completed evolve run directories for failure clustering.")
    p_pg.add_argument("--domain", required=True, help="Target domain (e.g. data-analytics, software-engineering).")
    p_pg.add_argument("--cluster", default=None, help="Optional specific cluster name (defaults to top cluster in domain).")
    p_pg.add_argument("--tasks", required=True, help="Train-only tasks JSON path.")
    p_pg.add_argument("--domains-dir", default=str(REPO_ROOT / "domains"))
    p_pg.add_argument("--exclusions", default=str(REPO_ROOT / "domains/software-engineering/.natlang/exclusions.json"))
    p_pg.add_argument("--held-manifest", action="append", default=[])
    p_pg.add_argument("--architect-server", default="https://integrate.api.nvidia.com/v1")
    p_pg.add_argument("--architect-model", default="nvidia/nemotron-3-ultra-550b-a55b")
    p_pg.add_argument("--architect-api-key-env", default="NVIDIA_API_KEY")
    p_pg.add_argument("--executor-server", default="http://127.0.0.1:18710/v1")
    p_pg.add_argument("--executor-model", default="inkling2-mini-evolve-rl-v19-step93")
    p_pg.add_argument("--cluster-tasks", type=int, default=4)
    p_pg.add_argument("--guard-tasks", type=int, default=3)
    p_pg.add_argument("--min-flips", type=int, default=2)
    p_pg.add_argument("--max-seconds", type=int, default=240)
    p_pg.add_argument("--dry-run-proposal", action="store_true", help="Validate proposal + natlang check without running Docker gate.")
    p_pg.add_argument("--apply", action="store_true", help="Write admitted edits back to domains/<domain>.")
    p_pg.add_argument("--out-dir", required=True)
    return ap.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    if args.cmd == "cluster-failures":
        return cmd_cluster_failures(args)
    if args.cmd == "propose-and-gate":
        return cmd_propose_and_gate(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
