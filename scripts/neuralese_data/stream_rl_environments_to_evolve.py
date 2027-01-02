#!/usr/bin/env python3
"""Continual single-epoch (`max_epochs = 1`) RL-environment-to-NatLang adapter.

Streams completely unseen, strictly decontaminated, multi-domain agentic tasks into
`DomainTaskSpec` batches under `<stream-root>/batch-XXXX/tasks.json` ready for BOTH
`natlang evolve` and `scripts/neuralese_data/tinker_rl_loop.py --max-epochs 1`.

Core guarantees:
  1. Strict single-epoch ledger (`<stream-root>/seen_task_ids.jsonl` + `cursor.json`):
     every emitted task's `id`, `sourceGroup`, and canonical upstream key are recorded;
     no task is ever emitted twice across batches, and prior trained pools can be
     pre-seeded so `batch-0001` starts 100% fresh.
  2. Fail-closed decontamination:
     loads ALL 10,241+ held-out IDs via `scripts/ingest_evolve_tasks.py:load_held_exclusions()`
     (including `training/public-10x-benchmark-exclusions.json`, `held-v3/v4/inv`, and
     `source-split-reservations.json`), PLUS explicit typed exclusions for all 11 BIRD dev
     DBs, all 148 BigCodeBench-Hard IDs, all Terminal-Bench 2.1 & Aider Polyglot slugs,
     Terminal-Lego's own `prime-data-excluded-tasks.jsonl`, all OOLONG-Synth test IDs &
     window IDs, all ContractNLI `test.json` docs (exact + prefix/5-gram near-duplicates),
     and all SciFact `claims_dev.jsonl` doc/claim IDs.
  3. Disk discipline (`< 1 GiB`):
     ALWAYS symlinks read-only SQLite DBs instead of copying, and downloads any temporary
     HuggingFace artifacts into a scratch temp directory cleaned up on exit.
  4. Shell-quoted `verifierCommand` strings (`shlex.join(...)`), NEVER JSON arrays, with
     all external oracles & verifiers isolated strictly outside agent workspaces.
  5. Live verification:
     executes BIRD gold SQL against symlinked read-only SQLite DBs, batch-verifies
     BigCodeBench `canonical_solution` and DS-1000 `reference_code` inside
     `natlang-swe-py312:v4` (gold PASS + cold stub FAIL), and supports live cold-workspace
     preflight checks across every task family.
"""
from __future__ import annotations

import argparse
import ast
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import os
import random
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import tomllib
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (
    str(REPO_ROOT / "scripts"),
    str(REPO_ROOT / "scripts" / "neuralese_data"),
    str(REPO_ROOT / "training" / "neuralese"),
):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import allenai_rl_adapters as allenai  # noqa: E402
import ingest_broad_domains as broad  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402
import v14_stream_adapters as v14  # noqa: E402
import v23_stream_adapters as v23  # noqa: E402
from natlang_neuralese.common.paths import resolve as resolve_logical_path  # noqa: E402

DEFAULT_STREAM_ROOT = resolve_logical_path("data_nvme", "evolve-single-epoch-stream")
DEFAULT_DOCKER_IMAGE = "natlang-swe-py312:v4"
DEFAULT_PRIOR_POOLS = (
    resolve_logical_path("data_nvme", "evolve-terminal-lego-20261215", "online-rl-pool-v1", "tasks.json"),
    resolve_logical_path("data_nvme", "evolve-terminal-lego-20261215", "online-rl-pool-v2", "tasks.json"),
    resolve_logical_path("data_nvme", "evolve-terminal-lego-20261215", "online-rl-pool-v3", "tasks.json"),
    resolve_logical_path("data_nvme", "evolve-terminal-lego-20261215", "online-rl-pool-v4-hard", "tasks.json"),
    resolve_logical_path("data_nvme", "evolve-broad-domains-20261220", "tasks_train.json"),
    resolve_logical_path("data_nvme", "evolve-context-folding-20261220", "tasks_train.json"),
)
DEFAULT_QUOTAS: dict[str, int] = {
    "repo_impact_triage": 15,
    "real_repo_tracing": 20,
    "terminal_lego": 22,
    "openthoughts_pymethods2test": 25,
    "openthoughts_nl2bash": 18,
    "bigcodebench_nonhard": 32,
    "dolci_instruct_code": 25,
    "polyglot_js": 55,
    "polyglot_cpp": 55,
    "dolci_think_math": 35,
    "bird_sql_train": 95,
    "contractnli_train": 35,
    "scifact_train": 30,
    "synth_long_context": 60,
    "deep_research": 15,
    "strict_multidoc": 15,
    "entity_matching": 20,
    "allenai_if_multi": 28,
}
V23_LARGE_QUOTAS: dict[str, int] = {
    # Software Engineering (~550)
    "repo_impact_triage": 20,
    "real_repo_tracing": 10,
    "terminal_lego": 0,
    "openthoughts_pymethods2test": 70,
    "openthoughts_nl2bash": 55,
    "bigcodebench_nonhard": 45,
    "dolci_instruct_code": 50,
    "polyglot_js": 45,
    "polyglot_cpp": 45,
    "seta_harbor": 35,
    "kodcode_v1": 150,
    "prime_verifiable_code": 120,
    # Data Analytics (~530)
    "bird_sql_train": 115,
    "dolci_think_math": 65,
    "gretel_sql_exec": 150,
    "finqa_train": 110,
    "tatqa_train": 90,
    # Legal & Scientific Evidence (~540)
    "contractnli_train": 40,
    "scifact_train": 30,
    "cuad_audit": 110,
    "lexglue_ecthr": 100,
    "lexglue_unfair_tos": 80,
    "lexglue_casehold": 60,
    "healthver_train": 75,
    "pubmedqa_train": 75,
    # Knowledge Operations (~520)
    "synth_long_context": 115,
    "allenai_if_multi": 75,
    "entity_matching": 45,
    "deep_research": 20,
    "strict_multidoc": 20,
    "musique_multihop": 130,
    "hotpotqa_multihop": 115,
}
DISALLOWED_BENCHMARK_SOURCES: frozenset[str] = frozenset({
    "oolong_val",
    "ds1000_datascience",
})


def _utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _download_file(url: str, dst: Path, timeout_s: float = 60.0) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "natlang-evolve-stream/1.0"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp, dst.open("wb") as out:
        shutil.copyfileobj(resp, out)
    return dst


def _dir_size_bytes(root: Path) -> int:
    total = 0
    if not root.exists():
        return 0
    for dirpath, _, filenames in os.walk(root, followlinks=False):
        dp = Path(dirpath)
        for fn in filenames:
            fp = dp / fn
            try:
                if not fp.is_symlink():
                    total += fp.stat().st_size
            except OSError:
                pass
    return total


def _extract_ts_json_const(ts_code: str, const_name: str) -> Any:
    m = re.search(rf"const\s+{re.escape(const_name)}\b[^=]*=\s*", ts_code)
    if not m:
        return None
    dec = json.JSONDecoder()
    obj, _ = dec.raw_decode(ts_code[m.end() :])
    return obj


def _strip_frontmatter(nl_text: str) -> str:
    txt = str(nl_text or "").strip()
    if txt.startswith("---"):
        parts = txt.split("---", 2)
        if len(parts) == 3:
            return parts[2].strip()
    return txt


def _extract_top_imports(code: str) -> set[str]:
    mods: set[str] = set()
    try:
        tree = ast.parse(code)
    except SyntaxError:
        for m in re.finditer(r"^\s*(?:import|from)\s+([A-Za-z_][A-Za-z0-9_]*)", code, flags=re.M):
            mods.add(m.group(1))
        return mods
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                mods.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            mods.add(node.module.split(".")[0])
    return mods


def _build_bcb_solution_stub(code_prompt: str, entry_point: str) -> str:
    text = str(code_prompt or "").rstrip()
    if re.search(rf"\bdef\s+{re.escape(entry_point)}\s*\(", text):
        return text + "\n    raise NotImplementedError('Implement solution')\n"
    return text + f"\n\ndef {entry_point}(*args, **kwargs):\n    raise NotImplementedError('Implement solution')\n"


# --------------------------------------------------------------------------- Fail-Closed Exclusions & Seen Ledger


def _norm_decontam_text(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", str(text or "").lower())).strip()


def _strip_wrapper_boilerplate(text: str) -> str:
    """Strip our own Markdown title header and ``## Output Contract`` footer so only upstream problem text is indexed."""
    s = str(text or "").strip()
    if s.startswith("# "):
        s = s.split("\n", 1)[1].strip() if "\n" in s else ""
    marker = "\n## Output Contract"
    if marker in s:
        s = s.split(marker, 1)[0].strip()
    return s


def _prompt_word_ngrams(text: str, n: int = 12, max_ngrams: int = 12) -> list[str]:
    words = _norm_decontam_text(text).split()
    if len(words) < n:
        return []
    step = max(1, (len(words) - n) // max(1, max_ngrams - 1))
    out: list[str] = []
    for i in range(0, len(words) - n + 1, step):
        out.append(" ".join(words[i : i + n]))
        if len(out) >= max_ngrams:
            break
    return out


class ExclusionIndex:
    """Fail-closed decontamination index across all held manifests, reservations, holdout pools, & public benchmarks."""

    def __init__(
        self,
        extra_manifests: list[str] | None = None,
        *,
        pub_excl_path: Path | None = None,
        reservations_path: Path | None = None,
    ) -> None:
        raw_ids, sources = evolve_ingest.load_held_exclusions(
            extra_manifests,
            reservations_path=reservations_path,
            pub_excl_path=pub_excl_path,
        )
        self.ids: set[str] = {str(x).strip() for x in raw_ids if str(x).strip()}
        self.sources: list[str] = list(sources)
        self.reservation_specs: list[dict[str, Any]] = evolve_ingest.load_held_reservation_specs(extra_manifests)
        self._compiled_patterns: list[tuple[str, re.Pattern[str]]] = []
        for spec in self.reservation_specs:
            for pat in spec.get("patterns") or ():
                if isinstance(pat, str) and pat:
                    self._compiled_patterns.append((pat, re.compile(pat)))
        self.bird_dev_dbs: set[str] = set(broad.BIRD_DEV_EXCLUDED_DBS)
        self.bcb_hard_ids: set[str] = set()
        self.aider_polyglot_slugs: set[str] = set()
        self.aider_polyglot_bare_slugs: set[str] = set()
        self.oolong_test_ids: set[str] = set()
        self.oolong_test_windows: set[str] = set()
        self.contractnli_test_doc_ids: set[int] = set()
        self.scifact_dev_doc_ids: set[int] = set()
        self.benchmark_prompt_hashes: dict[str, str] = {}
        self.benchmark_ngrams: dict[str, str] = {}

        pub_path = (
            Path(pub_excl_path).resolve()
            if pub_excl_path is not None
            else (REPO_ROOT / "training" / "public-10x-benchmark-exclusions.json")
        )
        if not pub_path.is_file():
            raise FileNotFoundError(f"Public 10x benchmark exclusions file not found (fail-closed): {pub_path}")
        try:
            pub = json.loads(pub_path.read_text(encoding="utf-8"))
        except Exception as exc:
            raise ValueError(f"Corrupt public 10x benchmark exclusions JSON ({pub_path}): {exc}") from exc
        if not isinstance(pub, dict) or not isinstance(pub.get("benchmarks"), dict):
            raise ValueError(f"Invalid public 10x benchmark exclusions schema in {pub_path}")
        bmap = pub["benchmarks"]
        bird_info = bmap.get("bird_sql_dev") or {}
        self.bird_dev_dbs.update(str(x) for x in (bird_info.get("db_ids") or []) if x)

        bcb_info = bmap.get("bigcodebench_hard") or {}
        for x in bcb_info.get("excluded_ids") or []:
            sx = str(x).strip()
            if sx:
                self.bcb_hard_ids.add(sx)
                if sx.startswith("BigCodeBench/"):
                    self.bcb_hard_ids.add(sx.split("/", 1)[1])

        ap_info = bmap.get("aider_polyglot") or {}
        for x in (ap_info.get("slugs") or []) + (ap_info.get("task_ids") or []) + (ap_info.get("source_groups") or []):
            sx = str(x).strip().lower()
            if not sx:
                continue
            self.aider_polyglot_slugs.add(sx)
            bare_cand = sx.split(":", 1)[-1]
            m_poly = re.match(r"^(?:aider_)?polyglot_[a-z0-9]+_(.+)$", bare_cand)
            if m_poly:
                bare = m_poly.group(1)
                self.aider_polyglot_bare_slugs.add(bare)
                self.aider_polyglot_bare_slugs.add(bare.replace("-", "_"))
                self.aider_polyglot_bare_slugs.add(bare.replace("_", "-"))

        ol_info = bmap.get("oolong_synth_test") or {}
        for x in (ol_info.get("excluded_ids") or []) + (ol_info.get("task_ids") or []) + (ol_info.get("source_groups") or []):
            sx = str(x).strip()
            if not sx:
                continue
            self.oolong_test_ids.add(sx)
            m_tid = re.search(r"oolong_test_(\d+)", sx)
            if m_tid:
                self.oolong_test_ids.add(m_tid.group(1))
            m_win = re.search(r":win:(\d+)", sx)
            if m_win:
                self.oolong_test_windows.add(m_win.group(1))
            m_tail = re.search(r":(\d{6,})$", sx)
            if m_tail:
                self.oolong_test_ids.add(m_tail.group(1))

        cs_info = bmap.get("contractnli_scifact_test") or {}
        for x in (cs_info.get("doc_ids") or []) + (cs_info.get("excluded_ids") or []):
            sx = str(x).strip()
            m_cnli = re.search(r"contractnli:[^:]+:doc:(\d+)", sx)
            if m_cnli:
                self.contractnli_test_doc_ids.add(int(m_cnli.group(1)))
            m_sf = re.search(r"scifact:[^:]+:doc:(\d+)", sx)
            if m_sf:
                self.scifact_dev_doc_ids.add(int(m_sf.group(1)))

        # Fail-closed domain exclusions.json & materialized software-engineering / multi-domain holdout pools.
        for dom_excl_path in (
            REPO_ROOT / "domains" / "software-engineering" / ".natlang" / "exclusions.json",
            REPO_ROOT / "domains" / "game-arenas" / ".natlang" / "exclusions.json",
        ):
            if dom_excl_path.is_file():
                dom_data = json.loads(dom_excl_path.read_text(encoding="utf-8"))
                if not isinstance(dom_data, dict) or not isinstance(dom_data.get("excludedIds"), list):
                    raise ValueError(f"Corrupt domain exclusions JSON: {dom_excl_path}")
                self.ids.update(str(x).strip() for x in dom_data["excludedIds"] if str(x or "").strip())
                self.sources.append(str(dom_excl_path))

        # Explicitly include held-v2 (alongside held-v3/v4/inv) fail-closed if present under data_nvme/lfm3-rl-dgx-20261029/ops.
        try:
            ops_root = resolve_logical_path("data_nvme", "lfm3-rl-dgx-20261029", "ops")
            for hv2_file in (ops_root / "held-v2" / "exclusion-ids.json", ops_root / "held-v2" / "manifest.json"):
                if hv2_file.is_file():
                    raw_hv2 = json.loads(hv2_file.read_text(encoding="utf-8"))
                    if isinstance(raw_hv2, list):
                        self.ids.update(str(x).strip() for x in raw_hv2 if str(x or "").strip())
                    elif isinstance(raw_hv2, dict):
                        for k in ("excluded_ids", "exclusion_ids", "ids", "task_ids", "source_groups"):
                            vals = raw_hv2.get(k)
                            if isinstance(vals, list):
                                self.ids.update(str(x).strip() for x in vals if str(x or "").strip())
                    self.sources.append(str(hv2_file))
        except Exception:
            pass

        self._load_evolve_holdout_pools()
        self._load_benchmark_prompt_fingerprints()

        self.normalized_ids: set[str] = {x.lower() for x in self.ids}
        self.normalized_ids.update(x.lower() for x in self.bcb_hard_ids)

    def _load_evolve_holdout_pools(self) -> None:
        """Exclude every non-train (holdout/sanity) task ID & sourceGroup from existing evolve pools."""
        try:
            data_nvme = resolve_logical_path("data_nvme")
        except Exception:
            return
        if not data_nvme.is_dir():
            return
        holdout_globs = [
            data_nvme / "evolve-terminal-lego-20261215" / "tasks.json",
            *sorted((data_nvme / "evolve-terminal-lego-20261215").glob("holdout-*/tasks*.json")),
            *sorted((data_nvme / "evolve-terminal-lego-20261215").glob("batch*/tasks*.json")),
            *sorted((data_nvme / "evolve-terminal-lego-20261215").glob("online-rl-pool-*/tasks*.json")),
            data_nvme / "evolve-broad-domains-20261220" / "tasks_holdout.json",
            data_nvme / "evolve-broad-domains-20261220" / "data-analytics" / "tasks_holdout.json",
            data_nvme / "evolve-broad-domains-20261220" / "legal-evidence" / "tasks_holdout.json",
            data_nvme / "evolve-context-folding-20261220" / "tasks_holdout.json",
            data_nvme / "evolve-knowledge-ops-20261220" / "tasks_holdout_20.json",
            data_nvme / "evolve-knowledge-ops-20261220" / "tasks_all.json",
            REPO_ROOT / "domains" / "game-arenas" / "tasks" / "holdout.json",
            REPO_ROOT / "domains" / "game-arenas" / "tasks" / "generalization_holdout.json",
            REPO_ROOT / "domains" / "game-arenas" / "tasks" / "sanity.json",
        ]
        seen_files: set[Path] = set()
        for tf in holdout_globs:
            if not tf.is_file():
                continue
            rtf = tf.resolve()
            if rtf in seen_files:
                continue
            seen_files.add(rtf)
            arr = json.loads(rtf.read_text(encoding="utf-8"))
            if not isinstance(arr, list):
                continue
            for item in arr:
                if not isinstance(item, dict):
                    continue
                sp = str(item.get("split") or "").strip().lower()
                if sp in ("", "train"):
                    continue
                tid = str(item.get("id") or "").strip()
                sg = str(item.get("sourceGroup") or "").strip()
                if tid:
                    self.ids.add(tid)
                if sg:
                    self.ids.add(sg)

    def _index_benchmark_text(self, label: str, text: str) -> None:
        cleaned = _strip_wrapper_boilerplate(text)
        norm = _norm_decontam_text(cleaned)
        if len(norm) < 32:
            return
        self.benchmark_prompt_hashes[hashlib.sha256(norm.encode("utf-8")).hexdigest()] = label
        self.benchmark_prompt_hashes[evolve_ingest.source_split_text_hash(cleaned)] = label
        for ng in _prompt_word_ngrams(cleaned, n=12, max_ngrams=8):
            self.benchmark_ngrams.setdefault(ng, label)

    def _load_benchmark_prompt_fingerprints(self) -> None:
        """Index normalized prompt hashes & 12-word n-grams from materialized Public 10x benchmark problem texts."""
        try:
            pub_bench_dir = resolve_logical_path("data_nvme", "public-10x-benchmark-20261220")
        except Exception:
            return
        all_tasks_path = pub_bench_dir / "all_tasks.json"
        if not all_tasks_path.is_file():
            return
        arr = json.loads(all_tasks_path.read_text(encoding="utf-8"))
        if not isinstance(arr, list):
            raise ValueError(f"Invalid public benchmark tasks JSON: {all_tasks_path}")
        for item in arr:
            if not isinstance(item, dict):
                continue
            tid = str(item.get("id") or item.get("sourceGroup") or "public_10x").strip()
            fam = str(item.get("taskFamily") or "").lower()
            ws_dir = item.get("sourceDir")
            indexed_file = False
            if ws_dir:
                for fname in ("INSTRUCTIONS.md", "prompt.md", "question.md", "BRIEF.md", "instruction.md", "problem.md", "nda.txt"):
                    fp = Path(str(ws_dir)) / fname
                    if fp.is_file():
                        try:
                            self._index_benchmark_text(tid, fp.read_text(encoding="utf-8", errors="replace")[:8000])
                            indexed_file = True
                        except OSError:
                            pass
                claims_fp = Path(str(ws_dir)) / "claims.json"
                if claims_fp.is_file():
                    try:
                        c_data = json.loads(claims_fp.read_text(encoding="utf-8"))
                        c_items = c_data if isinstance(c_data, list) else (c_data.get("claims") if isinstance(c_data, dict) else [])
                        for ci in (c_items or []):
                            ctext = ci.get("claim") or ci.get("text") if isinstance(ci, dict) else str(ci)
                            if ctext:
                                self._index_benchmark_text(tid, str(ctext))
                        indexed_file = True
                    except Exception:
                        pass
            if not indexed_file and fam.startswith("terminal-bench"):
                prompt = str(item.get("prompt") or "").strip()
                if prompt:
                    self._index_benchmark_text(tid, prompt)

    def match(self, *keys: str) -> str | None:
        from natlang_neuralese.rl.held_eval import reservation_share_held

        for k in keys:
            sk = str(k or "").strip()
            if not sk:
                continue
            if sk in self.ids:
                return sk
            for pat_str, pat_re in self._compiled_patterns:
                if pat_re.search(sk):
                    return f"reservation_pattern:{pat_str}"
            for spec in self.reservation_specs:
                for rule in spec.get("share_rules") or ():
                    if re.search(rule["pattern"], sk) and reservation_share_held(rule, sk):
                        return f"reservation_share:{sk}"
        return None

    def match_normalized_id(self, *keys: str) -> str | None:
        for k in keys:
            sk = str(k or "").strip()
            if not sk:
                continue
            if sk in self.ids or sk in self.bcb_hard_ids:
                return sk
            low = sk.lower()
            if low in self.normalized_ids:
                return low
        return None

    def is_aider_polyglot_excluded(self, slug: str, *, lang: str = "") -> str | None:
        raw = str(slug or "").strip().lower()
        if not raw:
            return None
        hyph = raw.replace("_", "-")
        snake = raw.replace("-", "_")
        for cand in (raw, hyph, snake):
            if cand in self.aider_polyglot_slugs or cand in self.aider_polyglot_bare_slugs:
                return cand
            if lang:
                pref = f"polyglot_{lang.lower()}_{cand}"
                if pref in self.aider_polyglot_slugs:
                    return pref
        return None

    def match_prompt(self, text: str) -> str | None:
        if not text or not text.strip():
            return None
        ss_hash = evolve_ingest.source_split_text_hash(text)
        if ss_hash in self.ids:
            return f"source_split_sha256:{ss_hash}"
        if ss_hash in self.benchmark_prompt_hashes:
            return f"benchmark_sha256:{self.benchmark_prompt_hashes[ss_hash]}"
        norm = _norm_decontam_text(text)
        if len(norm) >= 32:
            nh = hashlib.sha256(norm.encode("utf-8")).hexdigest()
            if nh in self.benchmark_prompt_hashes:
                return f"benchmark_norm_sha256:{self.benchmark_prompt_hashes[nh]}"
            for ng in _prompt_word_ngrams(text, n=12, max_ngrams=12):
                hit = self.benchmark_ngrams.get(ng)
                if hit is not None:
                    return f"benchmark_12gram:{hit}"
        for pat_str, pat_re in self._compiled_patterns:
            if pat_re.search(text):
                return f"reservation_pattern:{pat_str}"
        return None


class SeenLedger:
    """Append-only single-epoch seen-task ledger (`seen_task_ids.jsonl`)."""

    def __init__(self, ledger_path: Path) -> None:
        self.path = ledger_path
        self.seen_keys: set[str] = set()
        self.records_count: int = 0
        if self.path.is_file():
            with self.path.open("r", encoding="utf-8") as fh:
                for line in fh:
                    if not line.strip():
                        continue
                    rec = json.loads(line)
                    self.records_count += 1
                    for field in ("task_id", "source_group", "canonical_key"):
                        val = str(rec.get(field) or "").strip()
                        if val:
                            self.seen_keys.add(val)

    def is_seen(self, *keys: str) -> bool:
        for k in keys:
            sk = str(k or "").strip()
            if sk and sk in self.seen_keys:
                return True
        return False

    def seed_from_task_files(self, task_files: list[Path]) -> int:
        added = 0
        new_rows: list[dict[str, Any]] = []
        now = _utc_now()
        for tf in task_files:
            if not tf.is_file():
                continue
            arr = json.loads(tf.read_text(encoding="utf-8"))
            if not isinstance(arr, list):
                raise ValueError(f"Expected JSON list in prior pool file {tf}")
            for item in arr:
                if not isinstance(item, dict):
                    continue
                tid = str(item.get("id") or "").strip()
                sg = str(item.get("sourceGroup") or "").strip()
                if not tid and not sg:
                    continue
                if self.is_seen(tid, sg):
                    continue
                # Extract canonical key for ContractNLI / BIRD / Terminal-Lego if recognizable.
                canon = ""
                if tid.startswith("le_nda_train_doc"):
                    canon = f"contractnli:doc:{tid.removeprefix('le_nda_train_doc')}"
                elif tid.startswith("task_") and tid[5:].isdigit():
                    canon = f"terminal_lego:{tid}"
                rec = {
                    "task_id": tid,
                    "source_group": sg,
                    "canonical_key": canon,
                    "source": f"prior_pool:{tf.parent.name}",
                    "batch_id": "prior-pool-seed",
                    "ts": now,
                }
                new_rows.append(rec)
                for k in (tid, sg, canon):
                    if k:
                        self.seen_keys.add(k)
                added += 1
        if new_rows:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as fh:
                for r in new_rows:
                    fh.write(json.dumps(r, ensure_ascii=False) + "\n")
            self.records_count += len(new_rows)
        return added

    def record_batch(self, entries: list[dict[str, Any]], batch_id: str) -> None:
        if not entries:
            return
        now = _utc_now()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("a", encoding="utf-8") as fh:
            for e in entries:
                rec = {
                    "task_id": str(e["task_id"]),
                    "source_group": str(e["source_group"]),
                    "canonical_key": str(e.get("canonical_key") or ""),
                    "source": str(e["source"]),
                    "batch_id": batch_id,
                    "ts": now,
                }
                fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
                for k in (rec["task_id"], rec["source_group"], rec["canonical_key"]):
                    if k:
                        self.seen_keys.add(k)
        self.records_count += len(entries)


# --------------------------------------------------------------------------- External Verifier Scripts


VERIFY_REPO_TRIAGE_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for multi-file repository impact triage tasks."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    pred = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if not isinstance(pred, dict):
    print(json.dumps({"passed": False, "error": "decision.json must be a JSON object"}))
    sys.exit(1)

expected = json.loads(oracle_path.read_text(encoding="utf-8"))["expected"]
errors = []

for key in ("repo_id", "symbol_module", "risk_tier"):
    if key in expected:
        if str(pred.get(key) or "").strip() != str(expected[key]).strip():
            errors.append(f"{key}: expected {expected[key]!r}, got {pred.get(key)!r}")

if "requires_migration" in expected:
    if not isinstance(pred.get("requires_migration"), bool) or pred.get("requires_migration") != bool(expected["requires_migration"]):
        errors.append(f"requires_migration: expected {expected['requires_migration']!r}, got {pred.get('requires_migration')!r}")

if "affected_modules" in expected:
    raw_mods = pred.get("affected_modules")
    if not isinstance(raw_mods, list) or not all(isinstance(x, str) for x in raw_mods):
        errors.append("affected_modules must be a list of strings")
    else:
        exp_set = sorted({str(x).strip() for x in expected["affected_modules"] if str(x).strip()})
        act_set = sorted({str(x).strip() for x in raw_mods if str(x).strip()})
        if exp_set != act_set:
            errors.append(f"affected_modules mismatch: expected {exp_set}, got {act_set}")

passed = len(errors) == 0
print(json.dumps({"passed": passed, "errors": errors[:8]}, ensure_ascii=False))
sys.exit(0 if passed else 1)
'''

VERIFY_REPO_TRACING_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for real-repo static/semantic tracing tasks (answer-list)."""
import json
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

if isinstance(raw, dict):
    for k in ("answers", "results", "items", "sites", "callers", "deps"):
        if isinstance(raw.get(k), list):
            raw = raw[k]
            break

if not isinstance(raw, list) or not all(isinstance(x, str) for x in raw):
    print(json.dumps({"passed": False, "error": "answer.json must be a JSON array of strings"}))
    sys.exit(1)

expected = json.loads(oracle_path.read_text(encoding="utf-8"))["expected"]
exp_norm = sorted({str(x).strip() for x in expected if str(x).strip()})
act_norm = sorted({str(x).strip() for x in raw if str(x).strip()})

passed = exp_norm == act_norm
missing = [x for x in exp_norm if x not in act_norm]
extra = [x for x in act_norm if x not in exp_norm]
print(json.dumps({
    "passed": passed,
    "expected_count": len(exp_norm),
    "actual_count": len(act_norm),
    "missing_preview": missing[:5],
    "extra_preview": extra[:5],
}, ensure_ascii=False))
sys.exit(0 if passed else 1)
'''

VERIFY_MULTIDOC_QA_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for multi-document QA and deep-research tasks."""
import json
import re
import string
import sys
from collections import Counter
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
pred_path = Path(sys.argv[2]).resolve()

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

raw_text = pred_path.read_text(encoding="utf-8").strip()
if not raw_text:
    print(json.dumps({"passed": False, "error": "empty answer file"}))
    sys.exit(1)

pred_str = raw_text
if pred_path.suffix == ".json":
    try:
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict):
            val = parsed.get("answer")
            if val is None:
                val = parsed.get("choice")
            if val is None:
                print(json.dumps({"passed": False, "error": "answer.json must contain 'answer'"}))
                sys.exit(1)
            pred_str = str(val).strip()
        elif isinstance(parsed, (str, int, float)):
            pred_str = str(parsed).strip()
        else:
            print(json.dumps({"passed": False, "error": "unsupported JSON value"}))
            sys.exit(1)
    except Exception as exc:
        print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
        sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
expected = str(oracle["expected"]).strip()
spec = oracle.get("oracle")

def norm_qa(s: str) -> str:
    s = s.lower()
    s = "".join(ch for ch in s if ch not in set(string.punctuation))
    s = re.sub(r"\b(a|an|the)\b", " ", s)
    return " ".join(s.split())

def token_f1(pred: str, gold: str) -> float:
    p_toks = norm_qa(pred).split()
    g_toks = norm_qa(gold).split()
    if not p_toks and not g_toks:
        return 1.0
    if not p_toks or not g_toks:
        return 0.0
    common = Counter(p_toks) & Counter(g_toks)
    num_same = sum(common.values())
    if num_same == 0:
        return 0.0
    prec = num_same / len(p_toks)
    rec = num_same / len(g_toks)
    return 2.0 * prec * rec / (prec + rec)

if spec == "exact" or (isinstance(spec, dict) and spec.get("level") == "exact"):
    # Handle multiple-choice answers like "A" / "B" / "C" / "D" cleanly.
    if expected in ("A", "B", "C", "D"):
        m = re.match(r"^\s*([A-D])(?:\b|[.)])", pred_str.upper())
        act = m.group(1) if m else pred_str.strip().upper()
        passed = act == expected
    else:
        passed = pred_str.strip().lower() == expected.lower()
    print(json.dumps({"passed": passed, "mode": "exact", "pred": pred_str[:120]}))
    sys.exit(0 if passed else 1)

alternates = [expected]
threshold = 0.80
if isinstance(spec, dict):
    alternates.extend(str(x).strip() for x in (spec.get("alternates") or []) if str(x).strip())
    if spec.get("threshold") is not None:
        threshold = float(spec["threshold"])

best_f1 = 0.0
exact_hit = False
for cand in alternates:
    if norm_qa(pred_str) == norm_qa(cand) and norm_qa(cand):
        exact_hit = True
        best_f1 = 1.0
        break
    best_f1 = max(best_f1, token_f1(pred_str, cand))

passed = exact_hit or (best_f1 >= threshold)
print(json.dumps({"passed": passed, "mode": "qa_span", "f1": round(best_f1, 4), "threshold": threshold}))
sys.exit(0 if passed else 1)
'''

VERIFY_BIRD_EX_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for BIRD-SQL train tasks (tolerance-aware EX)."""
import itertools
import json
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path

FLOAT_TOL = 1e-2

def strip_sql_comments_and_fences(raw_sql: str) -> str:
    txt = str(raw_sql or "").strip()
    if txt.startswith("```"):
        lines = [ln for ln in txt.splitlines() if not ln.strip().startswith("```")]
        txt = "\n".join(lines).strip()
    txt = re.sub(r"(?m)^\s*--.*$", "", txt)
    txt = re.sub(r"/\*.*?\*/", "", txt, flags=re.S)
    return txt.strip().rstrip(";").strip()

def norm_cell(val):
    if val is None:
        return ("N", None)
    if isinstance(val, bool):
        return ("F", float(int(val)))
    if isinstance(val, (int, float)):
        f = float(val)
        return ("F", f) if math.isfinite(f) else ("S", str(val))
    s = str(val).strip()
    if re.fullmatch(r"-?\d+(?:\.\d+)?", s):
        f = float(s)
        if math.isfinite(f):
            return ("F", f)
    return ("S", s)

def cells_equal(a, b, tol=FLOAT_TOL) -> bool:
    if a[0] != b[0]:
        return False
    if a[0] == "F":
        return math.isclose(a[1], b[1], rel_tol=1e-4, abs_tol=tol)
    return a[1] == b[1]

def rows_equal(ra, rb, tol=FLOAT_TOL) -> bool:
    return len(ra) == len(rb) and all(cells_equal(x, y, tol=tol) for x, y in zip(ra, rb))

def _match_unordered(gold_rows, pred_rows, tol=FLOAT_TOL) -> bool:
    if len(gold_rows) != len(pred_rows):
        return False
    def qcell(c):
        return (c[0], round(c[1], 3)) if c[0] == "F" else c
    if Counter(tuple(qcell(c) for c in r) for r in gold_rows) == Counter(tuple(qcell(c) for c in r) for r in pred_rows):
        return True
    if len(gold_rows) > 256:
        return False
    used = [False] * len(pred_rows)
    for gr in gold_rows:
        hit = False
        for idx, pr in enumerate(pred_rows):
            if not used[idx] and rows_equal(gr, pr, tol=tol):
                used[idx] = True
                hit = True
                break
        if not hit:
            return False
    return True

def _dedup_rows(rows):
    uniq = []
    for r in rows:
        if not any(rows_equal(r, u) for u in uniq):
            uniq.append(r)
    return uniq

def compare_results(gold_raw, pred_raw, ordered: bool) -> tuple[bool, str]:
    gold = [tuple(norm_cell(c) for c in r) for r in gold_raw]
    pred = [tuple(norm_cell(c) for c in r) for r in pred_raw]
    if not gold and not pred:
        return True, "both_empty"
    if not gold or not pred:
        return False, "empty_mismatch"
    if len(gold[0]) != len(pred[0]):
        return False, f"col_mismatch:{len(gold[0])}!={len(pred[0])}"

    def _m(g, p):
        if ordered:
            return (len(g) == len(p) and all(rows_equal(a, b) for a, b in zip(g, p))), "ordered"
        if _match_unordered(g, p):
            return True, "multiset"
        if len(g) <= 250 and len(p) <= 250 and _match_unordered(_dedup_rows(g), _dedup_rows(p)):
            return True, "set"
        return False, "mismatch"

    ok, mode = _m(gold, pred)
    if ok:
        return True, mode
    ncols = len(gold[0])
    if 2 <= ncols <= 5 and (len(gold) == len(pred) or not ordered):
        for perm in itertools.permutations(range(ncols)):
            if perm == tuple(range(ncols)):
                continue
            perm_p = [tuple(r[i] for i in perm) for r in pred]
            pok, pmode = _m(gold, perm_p)
            if pok:
                return True, f"{pmode}_colperm"
    return False, mode

oracle_path = Path(sys.argv[1]).resolve()
query_path = Path(sys.argv[2]).resolve()
db_path = Path(sys.argv[3]).resolve()

if not query_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {query_path.name}"}))
    sys.exit(1)
if not db_path.exists():
    print(json.dumps({"passed": False, "error": f"missing database {db_path}"}))
    sys.exit(1)

cleaned = strip_sql_comments_and_fences(query_path.read_text(encoding="utf-8"))
if not cleaned:
    print(json.dumps({"passed": False, "error": f"empty {query_path.name}"}))
    sys.exit(1)
if not re.match(r"^(SELECT|WITH)\b", cleaned, flags=re.I):
    print(json.dumps({"passed": False, "error": "only read-only SELECT/WITH queries allowed"}))
    sys.exit(1)
if ";" in cleaned:
    print(json.dumps({"passed": False, "error": "multiple SQL statements are not allowed"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
expected_rows = oracle["expected_rows"]
ordered = bool(oracle.get("ordered", False))

deadline = time.monotonic() + 15.0
conn = sqlite3.connect(f"file:{db_path.resolve()}?mode=ro", uri=True)
conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10000)
try:
    actual_raw = conn.execute(cleaned).fetchall()
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"SQL error: {exc}"}))
    sys.exit(1)
finally:
    conn.close()

passed, mode = compare_results(expected_rows, actual_raw, ordered=ordered)
print(json.dumps({
    "passed": passed,
    "mode": mode,
    "expected_rows": len(expected_rows),
    "actual_rows": len(actual_raw),
}, ensure_ascii=False))
sys.exit(0 if passed else 1)
'''

VERIFY_BCB_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for BigCodeBench non-hard unittest suites (runs inside Docker)."""
import json
import os
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
solution_path = Path(sys.argv[2]).resolve()
timeout_s = float(sys.argv[3]) if len(sys.argv) > 3 else 30.0

if not solution_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {solution_path.name}"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
test_code = str(oracle["test"])
entry_point = str(oracle.get("entry_point") or "task_func")
sol_code = solution_path.read_text(encoding="utf-8")

runner_code = textwrap.dedent("""
import io, json, sys, unittest
from pathlib import Path

sol_path = Path(sys.argv[1])
test_path = Path(sys.argv[2])
entry_point = sys.argv[3]

ns = {"__name__": "__main__", "__file__": str(sol_path)}
try:
    exec(compile(sol_path.read_text(encoding="utf-8"), str(sol_path), "exec"), ns)
except Exception as exc:
    print(json.dumps({"passed": False, "stage": "import_solution", "error": f"{type(exc).__name__}: {exc}"}))
    sys.exit(1)

if entry_point not in ns or not callable(ns[entry_point]):
    print(json.dumps({"passed": False, "stage": "entry_point", "error": f"missing callable {entry_point}"}))
    sys.exit(1)

test_ns = dict(ns)
test_ns["__name__"] = "bigcodebench_test"
test_ns["__file__"] = str(test_path)
try:
    exec(compile(test_path.read_text(encoding="utf-8"), str(test_path), "exec"), test_ns)
except Exception as exc:
    print(json.dumps({"passed": False, "stage": "load_tests", "error": f"{type(exc).__name__}: {exc}"}))
    sys.exit(1)

loader = unittest.TestLoader()
suite = unittest.TestSuite()
for val in list(test_ns.values()):
    if isinstance(val, type) and issubclass(val, unittest.TestCase) and val is not unittest.TestCase:
        suite.addTests(loader.loadTestsFromTestCase(val))

buf = io.StringIO()
result = unittest.TextTestRunner(stream=buf, verbosity=1).run(suite)
passed = result.testsRun > 0 and result.wasSuccessful()
payload = {"passed": passed, "tests_run": result.testsRun, "failures": len(result.failures), "errors": len(result.errors)}
if not passed:
    payload["details"] = [f"{tc}: {tb.strip()[-350:]}" for tc, tb in (result.failures + result.errors)[:2]]
print(json.dumps(payload, ensure_ascii=False))
sys.exit(0 if passed else 1)
""").strip() + "\n"

with tempfile.TemporaryDirectory(prefix="bcb_v_") as td:
    td_path = Path(td)
    work_dir = td_path / "work"
    work_dir.mkdir()
    (td_path / "solution.py").write_text(sol_code, encoding="utf-8")
    (td_path / "test_suite.py").write_text(test_code, encoding="utf-8")
    (td_path / "runner.py").write_text(runner_code, encoding="utf-8")
    env = dict(os.environ)
    env["MPLBACKEND"] = "Agg"
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    try:
        proc = subprocess.run(
            [sys.executable, str(td_path / "runner.py"), str(td_path / "solution.py"), str(td_path / "test_suite.py"), entry_point],
            cwd=str(work_dir),
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        print(json.dumps({"passed": False, "error": f"timeout after {timeout_s:.0f}s"}))
        sys.exit(1)
    out = proc.stdout.strip().splitlines()[-1] if proc.stdout.strip() else ""
    if out:
        print(out)
    else:
        print(json.dumps({"passed": False, "error": (proc.stderr or "verifier crashed")[-400:]}))
    sys.exit(0 if proc.returncode == 0 else 1)
'''

VERIFY_ENTITY_MATCHING_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for entity-matching batches (exact F1 >= min_f1)."""
import json
import sys
from pathlib import Path

oracle = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
pred_path = Path(sys.argv[2])
min_f1 = float(sys.argv[3]) if len(sys.argv) > 3 else 0.80

if not pred_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {pred_path.name}"}))
    sys.exit(1)

try:
    raw = json.loads(pred_path.read_text(encoding="utf-8"))
except Exception as exc:
    print(json.dumps({"passed": False, "error": f"invalid JSON: {exc}"}))
    sys.exit(1)

pred_map = {}
if isinstance(raw, dict) and isinstance(raw.get("predictions"), list):
    raw = raw["predictions"]
if isinstance(raw, list):
    for row in raw:
        if isinstance(row, dict) and "pair_id" in row:
            pred_map[str(row["pair_id"])] = bool(row.get("match"))
elif isinstance(raw, dict):
    for k, v in raw.items():
        pred_map[str(k)] = bool(v)

tp = fp = fn = tn = missing = 0
for pid, gold in oracle["labels"].items():
    if pid not in pred_map:
        missing += 1
        pred = False
    else:
        pred = bool(pred_map[pid])
    if gold and pred:
        tp += 1
    elif (not gold) and pred:
        fp += 1
    elif gold and (not pred):
        fn += 1
    else:
        tn += 1

prec = tp / (tp + fp) if (tp + fp) else (1.0 if fn == 0 else 0.0)
rec = tp / (tp + fn) if (tp + fn) else (1.0 if fp == 0 else 0.0)
f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
passed = (missing == 0) and (f1 >= min_f1)
print(json.dumps({"passed": passed, "f1": round(f1, 4), "precision": round(prec, 4), "recall": round(rec, 4), "tp": tp, "fp": fp, "fn": fn, "missing": missing}))
sys.exit(0 if passed else 1)
'''


VERIFY_OT_NL2BASH_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for OpenThoughts-Agent-v1-RL terminal automation tasks."""
import json
import sys
from pathlib import Path

expected_path = Path(sys.argv[1]).resolve()
cand_paths = [Path(p) for p in sys.argv[2:]]

actual_path = next((p for p in cand_paths if p.is_file()), None)
if actual_path is None:
    print(json.dumps({"passed": False, "error": f"missing output file (checked {[str(p) for p in cand_paths]})"}))
    sys.exit(1)

act_bytes = actual_path.read_bytes()
if len(act_bytes) == 0:
    print(json.dumps({"passed": False, "error": f"output file {actual_path} is empty"}))
    sys.exit(1)

exp_bytes = expected_path.read_bytes()
passed = act_bytes == exp_bytes
print(json.dumps({
    "passed": passed,
    "output_path": str(actual_path),
    "expected_bytes": len(exp_bytes),
    "actual_bytes": len(act_bytes),
}))
sys.exit(0 if passed else 1)
'''


def _write_shared_verifiers(verifiers_dir: Path) -> dict[str, Path]:
    verifiers_dir.mkdir(parents=True, exist_ok=True)
    broad_verifiers = broad._write_verifiers(verifiers_dir)
    specs = {
        "repo_triage": ("verify_repo_triage.py", VERIFY_REPO_TRIAGE_SCRIPT),
        "repo_tracing": ("verify_repo_tracing.py", VERIFY_REPO_TRACING_SCRIPT),
        "multidoc_qa": ("verify_multidoc_qa.py", VERIFY_MULTIDOC_QA_SCRIPT),
        "bird_sql": ("verify_bird_sql.py", VERIFY_BIRD_EX_SCRIPT),
        "bcb": ("verify_bcb.py", VERIFY_BCB_SCRIPT),
        "entity_matching": ("verify_entity_matching.py", VERIFY_ENTITY_MATCHING_SCRIPT),
        "ot_nl2bash": ("verify_ot_nl2bash.py", VERIFY_OT_NL2BASH_SCRIPT),
    }
    out = {
        "contractnli": broad_verifiers["contractnli"],
        "evidence": broad_verifiers["evidence"],
    }
    for key, (fname, body) in specs.items():
        p = verifiers_dir / fname
        p.write_text(body.lstrip(), encoding="utf-8")
        p.chmod(0o755)
        out[key] = p
    out.update(allenai.write_allenai_verifiers(verifiers_dir))
    out.update(v14.write_v14_verifiers(verifiers_dir))
    out.update(v23.write_v23_verifiers(verifiers_dir))
    return out


# --------------------------------------------------------------------------- Adapter 1 & 2: Local Real-Repo Triage & Tracing


def _extract_repo_files(svcs: dict[str, Any]) -> dict[str, str]:
    if "repo" in svcs:
        files = _extract_ts_json_const(str(svcs["repo"]), "FILES")
        if isinstance(files, dict) and files:
            return {str(k): str(v) for k, v in files.items()}
    if "codebase" in svcs:
        mods = _extract_ts_json_const(str(svcs["codebase"]), "MODULES")
        if isinstance(mods, dict) and mods:
            out: dict[str, str] = {}
            for mobj in mods.values():
                if isinstance(mobj, dict) and mobj.get("path") and "content" in mobj:
                    out[str(mobj["path"])] = str(mobj["content"])
            if out:
                return out
    return {}


def _safe_rel_path(raw_rel: str) -> Path | None:
    rel = Path(str(raw_rel).lstrip("/"))
    if not rel.parts or any(part in ("..", ".", "") for part in rel.parts):
        return None
    return rel


def stream_repo_impact_triage(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verifier_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    jsonl_path: Path = resolve_logical_path(
        "data_nvme", "rl-tasks-new-20261209-v4", "rebalanced-priority", "priority-active-band-v4.jsonl"
    ),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0 or not jsonl_path.is_file():
        return [], [], {"available": False, "emitted": 0}
    candidates: list[dict[str, Any]] = []
    skipped = Counter()
    with jsonl_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get("family") != "ext_strict_repo_pipeline_strict_repo_impact_triage":
                continue
            if str(row.get("split") or "train").lower() != "train":
                skipped["non_train"] += 1
                continue
            rid = str(row.get("id") or "").strip()
            sgs = [str(g) for g in (row.get("source_groups") or []) if g]
            sids = [str(x) for x in (row.get("source_ids") or []) if x]
            if excl.match(rid, *sgs, *sids):
                skipped["excluded"] += 1
                continue
            if seen.is_seen(rid, f"repo_triage:{rid}"):
                skipped["seen"] += 1
                continue
            candidates.append(row)

    # Stratify by repo name so we don't cluster all tasks on one repo.
    by_repo: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in candidates:
        repo_tag = next((g for g in (row.get("source_groups") or []) if str(g).startswith("codebase:")), "misc")
        by_repo[str(repo_tag)].append(row)
    for grp in by_repo.values():
        grp.sort(key=lambda r: str(r["id"]))
        rng.shuffle(grp)

    selected: list[dict[str, Any]] = []
    keys = sorted(by_repo.keys())
    pos = {k: 0 for k in keys}
    while len(selected) < quota:
        progressed = False
        for k in keys:
            if pos[k] < len(by_repo[k]):
                selected.append(by_repo[k][pos[k]])
                pos[k] += 1
                progressed = True
                if len(selected) >= quota:
                    break
        if not progressed:
            break

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    for idx, row in enumerate(selected):
        sem = row.get("semantics") or {}
        files = _extract_repo_files(sem.get("services") or {})
        expected = sem.get("expected")
        if not files or not isinstance(expected, dict):
            skipped["malformed"] += 1
            continue
        rid = str(row["id"])
        digest = hashlib.sha1(rid.encode()).hexdigest()[:10]
        tid = f"se_triage_{digest}"
        sg = f"strict-repo-triage:{rid}"
        if seen.is_seen(tid, sg, rid):
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        (ws / "repo").mkdir(parents=True, exist_ok=True)
        for frel, ftext in files.items():
            safe = _safe_rel_path(frel)
            if safe is None:
                continue
            dst = ws / "repo" / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_text(ftext, encoding="utf-8")

        root_nl = str((sem.get("files") or {}).get(sem.get("root", ""), ""))
        inputs = sem.get("inputs") or {}
        brief = (
            f"# Repository Impact Triage ({inputs.get('repo_id', tid)})\n\n"
            f"Target symbol: `{inputs.get('target_symbol', '')}`\n"
            f"Repository ID: `{inputs.get('repo_id', '')}`\n\n"
            "## Specification\n\n"
            f"{_strip_frontmatter(root_nl)}\n\n"
            "## Workspace & Output Contract\n\n"
            "All repository source files are located under `repo/`.\n"
            "Write your final JSON object to `decision.json` in the workspace root with keys:\n"
            "`repo_id` (string), `symbol_module` (string), `risk_tier` (`breaking_public_api` | `stateful_internal` | `shared_helper` | `leaf_local`), "
            "`requires_migration` (boolean), and `affected_modules` (sorted string array of dependent module paths).\n"
        )
        (ws / "BRIEF.md").write_text(brief, encoding="utf-8")
        broad._git_init_workspace(ws, f"init repo impact triage {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": rid, "expected": expected})
        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": "real_repo:impact_triage",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verifier_py), str(oracle_file), "decision.json"]),
                "prompt": (
                    f"Multi-file repository impact triage (`{inputs.get('target_symbol', '')}` in `repo/`): "
                    "Read `BRIEF.md`, inspect the Python codebase under `repo/` programmatically to trace definitions, "
                    "re-exports, cross-file callers, and state mutations, and write the exact `ImpactTriageResult` JSON "
                    "to `decision.json`."
                ),
                "tags": ["software-engineering", "code-analysis", "impact-triage", "multi-file", "python"],
                "packages": ["lang-python"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": rid, "source": "repo_impact_triage"})

    return tasks, ledger_entries, {"available": True, "candidates": len(candidates), "emitted": len(tasks), "skipped": dict(skipped)}


def stream_real_repo_tracing(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verifier_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    jsonl_path: Path = resolve_logical_path(
        "data_nvme", "rl-tasks-new-20261204", "real-repo-tracing", "verified", "cases.jsonl"
    ),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0 or not jsonl_path.is_file():
        return [], [], {"available": False, "emitted": 0}
    by_fam: dict[str, list[dict[str, Any]]] = defaultdict(list)
    skipped = Counter()
    allowed_fams = {
        "ext_real_repo_tracing_cross_file_callers",
        "ext_real_repo_tracing_transitive_leaf_deps",
        "ext_real_repo_tracing_state_mutation_sites",
    }
    with jsonl_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            fam = str(row.get("family") or "")
            if fam not in allowed_fams:
                continue
            if str(row.get("split") or "").lower() != "train":
                skipped["non_train"] += 1
                continue
            rid = str(row.get("id") or "").strip()
            sgs = [str(g) for g in (row.get("source_groups") or []) if g]
            sids = [str(x) for x in (row.get("source_ids") or []) if x]
            if excl.match(rid, *sgs, *sids):
                skipped["excluded"] += 1
                continue
            if seen.is_seen(rid, f"real-repo-tracing:{rid}"):
                skipped["seen"] += 1
                continue
            by_fam[fam].append(row)

    for grp in by_fam.values():
        grp.sort(key=lambda r: str(r["id"]))
        rng.shuffle(grp)

    selected: list[dict[str, Any]] = []
    fkeys = sorted(by_fam.keys())
    pos = {k: 0 for k in fkeys}
    while len(selected) < quota:
        progressed = False
        for k in fkeys:
            if pos[k] < len(by_fam[k]):
                selected.append(by_fam[k][pos[k]])
                pos[k] += 1
                progressed = True
                if len(selected) >= quota:
                    break
        if not progressed:
            break

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    fam_counts = Counter()
    for row in selected:
        sem = row.get("semantics") or {}
        files = _extract_repo_files(sem.get("services") or {})
        expected = sem.get("expected")
        if not files or not isinstance(expected, list):
            skipped["malformed"] += 1
            continue
        # Keep individual repo workspace compact (< 400 KB raw source) so total batch stays small.
        if sum(len(v) for v in files.values()) > 450_000:
            skipped["oversize_repo"] += 1
            continue
        rid = str(row["id"])
        fam_short = str(row["family"]).removeprefix("ext_real_repo_tracing_")
        digest = hashlib.sha1(rid.encode()).hexdigest()[:10]
        tid = f"se_trace_{fam_short[:8]}_{digest}"
        sg = f"real-repo-tracing:{rid}"
        if seen.is_seen(tid, sg, rid):
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        (ws / "repo").mkdir(parents=True, exist_ok=True)
        for frel, ftext in files.items():
            safe = _safe_rel_path(frel)
            if safe is None:
                continue
            dst = ws / "repo" / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_text(ftext, encoding="utf-8")

        root_nl = str((sem.get("files") or {}).get(sem.get("root", ""), ""))
        task_desc = _strip_frontmatter(root_nl)
        (ws / "BRIEF.md").write_text(
            f"# Real-Repository Static/Semantic Tracing ({fam_short})\n\n"
            f"{task_desc}\n\n"
            "## Workspace & Output Contract\n\n"
            "All repository files are unpacked under `repo/`.\n"
            "Write your exact final answer as a sorted JSON array of strings to `answer.json` in the workspace root.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init real repo tracing {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": rid, "family": fam_short, "expected": expected})
        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": f"real_repo:{fam_short}",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verifier_py), str(oracle_file), "answer.json"]),
                "prompt": (
                    f"Multi-file repository tracing task ({fam_short}): Read `BRIEF.md`, inspect the source tree "
                    "under `repo/` using Python/AST or grep/code tools to find the exact symbol relationships, and "
                    "write the complete JSON array of strings to `answer.json`."
                ),
                "tags": ["software-engineering", "code-tracing", fam_short, "multi-file", "python"],
                "packages": ["lang-python"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": rid, "source": "real_repo_tracing"})
        fam_counts[fam_short] += 1

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "by_subfamily": dict(fam_counts), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- Adapter 3: PrimeIntellect/Terminal-Lego-15k


def stream_terminal_lego(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    docker_image: str,
    start_offset: int,
    min_difficulty: str,
    hf_tmp: Path,
    repo_id: str = "PrimeIntellect/Terminal-Lego-15k",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any], int]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}, start_offset
    from huggingface_hub import hf_hub_download, snapshot_download

    tl_excl = set(excl.ids)
    # Fail-closed: prime-data-excluded-tasks.jsonl MUST load cleanly before admitting any Terminal-Lego task.
    excl_file = hf_hub_download(
        repo_id,
        "prime-data-excluded-tasks.jsonl",
        repo_type="dataset",
        local_dir=str(hf_tmp / "tl_meta"),
    )
    excl_path = Path(excl_file)
    if not excl_path.is_file():
        raise FileNotFoundError(f"Terminal-Lego prime-data-excluded-tasks.jsonl missing: {excl_path}")
    for line in excl_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        for k in ("task_id", "id", "name"):
            if row.get(k):
                tl_excl.add(str(row[k]))

    installed_pkgs = evolve_ingest.query_docker_image_packages(docker_image)
    installed_py = evolve_ingest.query_docker_python_packages(docker_image)
    diff_rank = {"easy": 0, "medium": 1, "hard": 2}
    min_rank = diff_rank.get(min_difficulty.lower(), 1)

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()
    cursor = max(1, int(start_offset))
    stride = 7
    max_rounds = 4

    for round_i in range(max_rounds):
        if len(tasks) >= quota:
            break
        need = quota - len(tasks)
        scan_n = max(need * 5, 160)
        cand_ids: list[str] = []
        while len(cand_ids) < scan_n and cursor < 15200:
            tid = f"task_{cursor:05d}"
            cursor += stride
            if tid in tl_excl or seen.is_seen(tid, f"terminal_lego:{tid}"):
                skipped["seen_or_excluded"] += 1
                continue
            cand_ids.append(tid)
        if not cand_ids:
            break

        toml_dir = Path(
            snapshot_download(
                repo_id=repo_id,
                repo_type="dataset",
                allow_patterns=[f"{tid}/task.toml" for tid in cand_ids],
                local_dir=str(hf_tmp / f"tl_r{round_i}"),
            )
        )
        qualified: list[tuple[str, dict[str, Any]]] = []
        for tid in cand_ids:
            tp = toml_dir / tid / "task.toml"
            if not tp.is_file():
                continue
            try:
                meta = tomllib.loads(tp.read_text(encoding="utf-8")).get("metadata", {})
            except Exception:
                continue
            diff = str(meta.get("difficulty") or "easy").lower()
            if diff_rank.get(diff, 0) < min_rank:
                skipped["below_min_difficulty"] += 1
                continue
            src_url = str(meta.get("source_url") or tid)
            if src_url in tl_excl or seen.is_seen(src_url):
                skipped["seen_or_excluded"] += 1
                continue
            qualified.append((tid, meta))
            if len(qualified) >= need * 2 + 20:
                break

        if not qualified:
            continue

        q_ids = [t for t, _ in qualified]
        patterns = (
            [f"{tid}/instruction.md" for tid in q_ids]
            + [f"{tid}/environment/task_file/**" for tid in q_ids]
            + [f"{tid}/tests/**" for tid in q_ids]
        )
        dl_dir = Path(
            snapshot_download(
                repo_id=repo_id,
                repo_type="dataset",
                allow_patterns=patterns,
                local_dir=str(hf_tmp / f"tl_r{round_i}"),
            )
        )

        for tid, meta in qualified:
            if len(tasks) >= quota:
                break
            tdir = dl_dir / tid
            inst = tdir / "instruction.md"
            tests_dir = tdir / "tests"
            task_file_dir = tdir / "environment" / "task_file"
            if not inst.is_file() or not (tests_dir / "test_outputs.py").is_file():
                skipped["missing_files"] += 1
                continue
            inst_text = inst.read_text(encoding="utf-8", errors="replace").strip()
            test_text = (tests_dir / "test_outputs.py").read_text(encoding="utf-8", errors="replace")
            test_sh = (tests_dir / "test.sh").read_text(encoding="utf-8", errors="replace") if (tests_dir / "test.sh").is_file() else ""
            incompat = evolve_ingest.detect_offline_sandbox_incompatibility(
                inst_text,
                test_text,
                test_sh,
                installed_packages=installed_pkgs,
                installed_python_packages=installed_py,
            )
            if incompat:
                skipped[f"offline_incompat:{incompat.split(':')[0]}"] += 1
                continue

            src_group = str(meta.get("source_url") or f"terminal-lego:{tid}")
            if (
                tid in tl_excl
                or src_group in tl_excl
                or excl.match(tid, src_group, f"terminal_lego:{tid}")
                or excl.match_prompt(inst_text)
                or seen.is_seen(tid, src_group, f"terminal_lego:{tid}")
            ):
                skipped["seen_or_excluded"] += 1
                continue
            # Enforce deterministic split parity with ingest_evolve_tasks.py so holdout/sanity tasks NEVER enter train.
            if evolve_ingest.assign_group_split(src_group, tid, tl_excl, sanity_ratio=0.1, holdout_ratio=0.1) != "train":
                skipped["non_train_split"] += 1
                continue

            ws = ws_root / tid
            ver_dir = oracle_dir / tid
            if ws.exists():
                shutil.rmtree(ws)
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            (ws / "task_file").mkdir(parents=True, exist_ok=True)
            if task_file_dir.is_dir():
                shutil.copytree(task_file_dir, ws / "task_file", dirs_exist_ok=True)
            shutil.copytree(tests_dir, ver_dir)

            tags = [str(t) for t in (meta.get("tags") or ["linux", "shell"])]
            diff = str(meta.get("difficulty") or "medium").lower()
            tasks.append(
                {
                    "id": tid,
                    "domain": "software-engineering",
                    "taskFamily": f"terminal_lego:{meta.get('category') or 'system-administration'}",
                    "sourceGroup": src_group,
                    "split": "train",
                    "difficulty": diff,
                    "sandbox": "docker",
                    "dockerImage": docker_image,
                    "containerWorkdir": "/app",
                    "sourceDir": str(ws),
                    "verifierDir": str(ver_dir),
                    "verifierCommand": shlex.join(["pytest", "-q", "/verifier/test_outputs.py"]),
                    "prompt": inst_text,
                    "tags": sorted(set(tags + ["terminal-lego", "linux"])),
                    "packages": ["lang-bash", "platform-linux-docker"],
                }
            )
            ledger_entries.append(
                {
                    "task_id": tid,
                    "source_group": src_group,
                    "canonical_key": f"terminal_lego:{tid}",
                    "source": "terminal_lego",
                }
            )

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "next_offset": cursor, "skipped": dict(skipped)}, cursor


# --------------------------------------------------------------------------- Adapter 3B & 3C: OpenThoughts-Agent-RL-5K & v1-RL


def _batch_verify_ot_pymethods_in_docker(
    candidates: list[dict[str, Any]],
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "ot5k_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    _save_json(
        work / "candidates.json",
        [
            {"name": c["name"], "solution": c["solution"], "test_solution": c["test_solution"]}
            for c in candidates
        ],
    )
    driver = r'''
import json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))

def check_one(item):
    with tempfile.TemporaryDirectory(prefix="ot5k_") as td:
        td_p = Path(td)
        app = td_p / "app"
        ver = td_p / "ver"
        app.mkdir()
        ver.mkdir()
        (ver / "test_solution.py").write_text(item["test_solution"], encoding="utf-8")
        env = dict(os.environ, PYTHONPATH=str(app), PYTHONDONTWRITEBYTECODE="1")
        # 1. Cold empty app must FAIL
        p_cold = subprocess.run(
            ["pytest", "-q", "-o", f"cache_dir={td_p}/pc1", str(ver / "test_solution.py")],
            cwd=str(app), env=env, capture_output=True, text=True, timeout=8,
        )
        if p_cold.returncode == 0:
            return None
        # 2. Gold solution.py must PASS
        (app / "solution.py").write_text(item["solution"], encoding="utf-8")
        p_gold = subprocess.run(
            ["pytest", "-q", "-o", f"cache_dir={td_p}/pc2", str(ver / "test_solution.py")],
            cwd=str(app), env=env, capture_output=True, text=True, timeout=10,
        )
        return item["name"] if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=8) as ex:
    passed = [x for x in ex.map(check_one, items) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=240,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def stream_openthoughts_pymethods2test(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/open-thoughts/OpenThoughts-Agent-RL-5K/resolve/main/tasks.parquet",
        hf_tmp / "openthoughts_rl_5k.parquet",
    )
    table = pq.read_table(pq_path)
    indices = list(range(table.num_rows))
    rng.shuffle(indices)

    skipped = Counter()
    probe_pool: list[dict[str, Any]] = []
    probe_limit = max(quota * 2, quota + 35)
    for i in indices:
        if len(probe_pool) >= probe_limit:
            break
        name = str(table["path"][i].as_py() or "").strip()
        if not name:
            continue
        tid = f"ot5k_{re.sub(r'[^A-Za-z0-9_]+', '_', name)}"
        sg = f"openthoughts-agent-rl-5k:{name}"
        if excl.match(name, tid, sg):
            skipped["excluded"] += 1
            continue
        if seen.is_seen(tid, sg, name):
            skipped["seen"] += 1
            continue
        tb = table["task_binary"][i].as_py()
        try:
            with tarfile.open(fileobj=io.BytesIO(tb), mode="r:*") as tf:
                names = set(tf.getnames())
                if not {"instruction.md", "solution/solution.py", "tests/test_solution.py"}.issubset(names):
                    skipped["missing_members"] += 1
                    continue
                inst = tf.extractfile("instruction.md").read().decode("utf-8", errors="replace").strip()
                sol = tf.extractfile("solution/solution.py").read().decode("utf-8", errors="replace")
                test_sol = tf.extractfile("tests/test_solution.py").read().decode("utf-8", errors="replace")
        except Exception:
            skipped["tar_error"] += 1
            continue
        if evolve_ingest.detect_offline_network_requirement(inst, test_sol):
            skipped["live_network"] += 1
            continue
        probe_pool.append(
            {"name": name, "tid": tid, "sg": sg, "instruction": inst, "solution": sol, "test_solution": test_sol}
        )

    passed_names = _batch_verify_ot_pymethods_in_docker(probe_pool, docker_image, hf_tmp)
    verified = [c for c in probe_pool if c["name"] in passed_names][:quota]

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    for item in verified:
        tid = item["tid"]
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "instruction.md").write_text(item["instruction"] + "\n", encoding="utf-8")
        (ws / "README.md").write_text(
            f"# OpenThoughts Python Method-to-Test ({item['name']})\n\n"
            "Read `instruction.md` and implement the complete Python solution in `/app/solution.py`.\n"
            "Write unit tests or run quick Python checks to verify edge cases before finishing.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init openthoughts 5k {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        (ver_dir / "test_solution.py").write_text(item["test_solution"], encoding="utf-8")

        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": "openthoughts_rl:pymethods2test",
                "sourceGroup": item["sg"],
                "split": "train",
                "difficulty": "medium",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": shlex.join([
                    "env",
                    "PYTHONPATH=/app",
                    "pytest",
                    "-q",
                    "-o",
                    "cache_dir=/tmp/pytest_cache",
                    "/verifier/test_solution.py",
                ]),
                "prompt": (
                    f"OpenThoughts-Agent-RL Python task ({item['name']}): Read `/app/instruction.md`, implement the "
                    "exact requested function(s) and edge-case handling in `/app/solution.py`, and verify with Python."
                ),
                "tags": ["openthoughts-rl", "python", "pymethods2test", "coding"],
                "packages": ["lang-python"],
            }
        )
        ledger_entries.append(
            {"task_id": tid, "source_group": item["sg"], "canonical_key": item["name"], "source": "openthoughts_pymethods2test"}
        )

    return tasks, ledger_entries, {
        "available": True,
        "probed": len(probe_pool),
        "docker_gold_verified": len(passed_names),
        "emitted": len(tasks),
        "skipped": dict(skipped),
    }


def _batch_verify_ot_nl2bash_in_docker(
    candidates: list[dict[str, Any]],
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "otv1_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    manifest = []
    for c in candidates:
        cdir = work / c["name"]
        seeds_dir = cdir / "seeds"
        seeds_dir.mkdir(parents=True, exist_ok=True)
        for rel, data in c["seeds"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = seeds_dir / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)
        (cdir / "solve.sh").write_bytes(c["solve_sh"])
        (cdir / "expected_output.txt").write_bytes(c["expected_bytes"])
        manifest.append(c["name"])
    _save_json(work / "manifest.json", manifest)

    driver = r'''
import json, shutil, subprocess
from pathlib import Path

names = json.loads(Path("/work/manifest.json").read_text(encoding="utf-8"))
passed = []
for nm in names:
    cdir = Path("/work") / nm
    ws = Path("/workspace")
    out_dir = Path("/output")
    if ws.exists():
        shutil.rmtree(ws)
    if out_dir.exists():
        shutil.rmtree(out_dir)
    shutil.copytree(cdir / "seeds", ws)
    out_dir.mkdir(parents=True, exist_ok=True)
    try:
        proc = subprocess.run(["bash", str(cdir / "solve.sh")], cwd=str(ws), capture_output=True, timeout=10)
    except Exception:
        continue
    if proc.returncode != 0:
        continue
    act = out_dir / "command_capture.txt"
    exp = cdir / "expected_output.txt"
    if act.is_file() and act.read_bytes() == exp.read_bytes() and len(act.read_bytes()) > 0:
        passed.append(nm)
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=240,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def stream_openthoughts_nl2bash(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_nl2bash_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/open-thoughts/OpenThoughts-Agent-v1-RL/resolve/main/tasks.parquet",
        hf_tmp / "openthoughts_v1_rl.parquet",
    )
    table = pq.read_table(pq_path)
    indices = list(range(table.num_rows))
    rng.shuffle(indices)

    skipped = Counter()
    probe_pool: list[dict[str, Any]] = []
    probe_limit = max(quota * 2, quota + 35)
    for i in indices:
        if len(probe_pool) >= probe_limit:
            break
        name = str(table["path"][i].as_py() or "").strip()
        if not name:
            continue
        tid = f"otv1_{re.sub(r'[^A-Za-z0-9_]+', '_', name)}"
        sg = f"openthoughts-agent-v1-rl:{name}"
        if excl.match(name, tid, sg):
            skipped["excluded"] += 1
            continue
        if seen.is_seen(tid, sg, f"otv1:{name}"):
            skipped["seen"] += 1
            continue
        tb = table["task_binary"][i].as_py()
        try:
            with tarfile.open(fileobj=io.BytesIO(tb), mode="r:*") as tf:
                members = {m.name: m for m in tf.getmembers() if m.isfile()}
                if not {"instruction.md", "solution/solve.sh", "tests/expected_output.txt"}.issubset(members.keys()):
                    skipped["missing_members"] += 1
                    continue
                inst = tf.extractfile(members["instruction.md"]).read().decode("utf-8", errors="replace").strip()
                solve_sh = tf.extractfile(members["solution/solve.sh"]).read()
                exp_bytes = tf.extractfile(members["tests/expected_output.txt"]).read()
                if not exp_bytes:
                    skipped["empty_expected"] += 1
                    continue
                seeds: dict[str, bytes] = {}
                for mname, mobj in members.items():
                    if mname.startswith("environment/seeds/"):
                        rel = mname.removeprefix("environment/seeds/")
                        if rel:
                            seeds[rel] = tf.extractfile(mobj).read()
        except Exception:
            skipped["tar_error"] += 1
            continue
        if not seeds:
            skipped["no_seeds"] += 1
            continue
        if evolve_ingest.detect_offline_network_requirement(inst, solve_sh.decode("utf-8", errors="replace")):
            skipped["live_network"] += 1
            continue
        probe_pool.append(
            {
                "name": name,
                "tid": tid,
                "sg": sg,
                "instruction": inst,
                "solve_sh": solve_sh,
                "expected_bytes": exp_bytes,
                "seeds": seeds,
            }
        )

    passed_names = _batch_verify_ot_nl2bash_in_docker(probe_pool, docker_image, hf_tmp)
    verified = [c for c in probe_pool if c["name"] in passed_names][:quota]

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    for item in verified:
        tid = item["tid"]
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        for rel, data in item["seeds"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = ws / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)
        # Keep instructions clear about writing `/workspace/command_capture.txt` (verifier accepts either /workspace or /output).
        adapted_inst = item["instruction"].replace("/output/command_capture.txt", "/workspace/command_capture.txt")
        (ws / "INSTRUCTION.md").write_text(adapted_inst + "\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init openthoughts v1 nl2bash {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(verify_nl2bash_py, ver_dir / "verify_ot_nl2bash.py")
        (ver_dir / "expected_output.txt").write_bytes(item["expected_bytes"])

        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": "openthoughts_rl:nl2bash",
                "sourceGroup": item["sg"],
                "split": "train",
                "difficulty": "medium",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/workspace",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": shlex.join([
                    "python3",
                    "/verifier/verify_ot_nl2bash.py",
                    "/verifier/expected_output.txt",
                    "/workspace/command_capture.txt",
                    "/output/command_capture.txt",
                ]),
                "prompt": (
                    f"Terminal automation task (OpenThoughts-Agent-v1-RL {item['name']}): "
                    "Read `/workspace/INSTRUCTION.md`, inspect the seeded files in `/workspace`, execute the required "
                    "shell/pipeline workflow, and write the exact captured output to `/workspace/command_capture.txt`."
                ),
                "tags": ["openthoughts-rl", "nl2bash", "bash", "linux", "terminal"],
                "packages": ["lang-bash", "platform-linux-docker"],
            }
        )
        ledger_entries.append(
            {"task_id": tid, "source_group": item["sg"], "canonical_key": f"otv1:{item['name']}", "source": "openthoughts_nl2bash"}
        )

    return tasks, ledger_entries, {
        "available": True,
        "probed": len(probe_pool),
        "docker_gold_verified": len(passed_names),
        "emitted": len(tasks),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- Adapter 4: BigCodeBench Non-Hard (Docker-Verified)


def _batch_verify_bcb_in_docker(
    candidates: list[dict[str, Any]],
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    """Run one batched Docker container verifying gold PASS and cold stub FAIL."""
    if not candidates:
        return set()
    work = tmp_dir / "bcb_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    payload_path = work / "candidates.json"
    _save_json(
        payload_path,
        [
            {
                "official_id": c["official_id"],
                "entry_point": c["entry_point"],
                "gold": c["code_prompt"] + "\n" + c["canonical_solution"],
                "stub": _build_bcb_solution_stub(c["code_prompt"], c["entry_point"]),
                "test": c["test"],
            }
            for c in candidates
        ],
    )
    (work / "verify_bcb.py").write_text(VERIFY_BCB_SCRIPT.lstrip(), encoding="utf-8")
    driver = r'''
import json, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))

def check_one(item):
    with tempfile.TemporaryDirectory(prefix="bcbchk_") as td:
        td_p = Path(td)
        op = td_p / "oracle.json"
        op.write_text(json.dumps({"entry_point": item["entry_point"], "test": item["test"]}), encoding="utf-8")
        gp = td_p / "gold.py"
        gp.write_text(item["gold"], encoding="utf-8")
        p_gold = subprocess.run([sys.executable, "/work/verify_bcb.py", str(op), str(gp), "8"], capture_output=True, text=True)
        if p_gold.returncode != 0:
            return None
        sp = td_p / "stub.py"
        sp.write_text(item["stub"], encoding="utf-8")
        p_stub = subprocess.run([sys.executable, "/work/verify_bcb.py", str(op), str(sp), "5"], capture_output=True, text=True)
        if p_stub.returncode == 0:
            return None
        return item["official_id"]

with ThreadPoolExecutor(max_workers=8) as ex:
    passed = [x for x in ex.map(check_one, items) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=240,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def stream_bigcodebench_nonhard(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_bcb_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/bigcode/bigcodebench/resolve/main/data/v0.1.4-00000-of-00001.parquet",
        hf_tmp / "bigcodebench_v0.1.4.parquet",
    )
    table = pq.read_table(pq_path)

    # Probe exact importable modules inside Docker image once.
    probe = subprocess.run(
        [
            "docker", "run", "--rm", docker_image, "python3", "-c",
            "import json, sys, pkgutil; mods = set(sys.stdlib_module_names) | {m.name for m in pkgutil.iter_modules()}; print(json.dumps(sorted(mods)))",
        ],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    docker_mods = set(json.loads(probe.stdout.strip()))

    skipped = Counter()
    eligible: list[dict[str, Any]] = []
    for i in range(table.num_rows):
        row = {c: table[c][i].as_py() for c in table.column_names}
        oid = str(row["task_id"]).strip()
        num_part = oid.split("/")[-1]
        tid = f"bcb_nh_{num_part}"
        sg = f"bigcodebench-nonhard:{oid}"

        # STRICT fail-closed exclusion of ALL 148 bigcodebench-hard IDs & all held exclusions!
        if (
            oid in excl.bcb_hard_ids
            or num_part in excl.bcb_hard_ids
            or excl.match(oid, tid, f"bcb_hard_{num_part}", f"bigcodebench-hard:{oid}", sg)
        ):
            skipped["excluded_hard_or_held"] += 1
            continue
        if seen.is_seen(tid, sg, oid):
            skipped["seen"] += 1
            continue

        libs_raw = row.get("libs")
        if isinstance(libs_raw, str):
            try:
                libs = ast.literal_eval(libs_raw)
            except Exception:
                libs = []
        else:
            libs = list(libs_raw or [])
        req_mods = {str(lib).split(".")[0] for lib in libs if str(lib).strip()}
        req_mods |= _extract_top_imports(str(row.get("code_prompt") or ""))
        req_mods |= _extract_top_imports(str(row.get("test") or ""))
        missing = [m for m in req_mods if m and m != "solution" and m not in docker_mods]
        if missing:
            skipped["missing_docker_module"] += 1
            continue

        inst = str(row.get("instruct_prompt") or row.get("complete_prompt") or "").strip()
        test_code = str(row.get("test") or "").strip()
        if evolve_ingest.detect_offline_network_requirement(inst, test_code):
            skipped["live_network"] += 1
            continue

        eligible.append(
            {
                "tid": tid,
                "official_id": oid,
                "sg": sg,
                "libs": [str(x) for x in libs],
                "entry_point": str(row.get("entry_point") or "task_func"),
                "instruct_prompt": inst,
                "code_prompt": str(row.get("code_prompt") or "").strip(),
                "canonical_solution": str(row.get("canonical_solution") or ""),
                "test": test_code,
            }
        )

    # Stratify across primary libraries, take ~2x quota to batch-verify inside Docker offline.
    by_lib: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in eligible:
        by_lib[item["libs"][0] if item["libs"] else "stdlib"].append(item)
    for grp in by_lib.values():
        grp.sort(key=lambda x: x["tid"])
        rng.shuffle(grp)

    probe_pool: list[dict[str, Any]] = []
    lkeys = sorted(by_lib.keys())
    pos = {k: 0 for k in lkeys}
    probe_limit = min(len(eligible), max(quota * 2, quota + 50))
    while len(probe_pool) < probe_limit:
        progressed = False
        for k in lkeys:
            if pos[k] < len(by_lib[k]):
                probe_pool.append(by_lib[k][pos[k]])
                pos[k] += 1
                progressed = True
                if len(probe_pool) >= probe_limit:
                    break
        if not progressed:
            break

    passed_ids = _batch_verify_bcb_in_docker(probe_pool, docker_image, hf_tmp)
    verified = [c for c in probe_pool if c["official_id"] in passed_ids][:quota]

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    lib_counts = Counter()
    for item in verified:
        tid = item["tid"]
        oid = item["official_id"]
        ep = item["entry_point"]
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "prompt.md").write_text(
            f"# {oid} (BigCodeBench Non-Hard)\n\n"
            f"{item['instruct_prompt']}\n\n"
            "## Function Contract\n\n"
            f"Implement `{ep}` in `solution.py` matching the signature and imports below:\n\n"
            f"```python\n{item['code_prompt']}\n```\n",
            encoding="utf-8",
        )
        (ws / "solution.py").write_text(_build_bcb_solution_stub(item["code_prompt"], ep), encoding="utf-8")
        broad._git_init_workspace(ws, f"init bigcodebench nonhard {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(verify_bcb_py, ver_dir / "verify_bcb.py")
        _save_json(
            ver_dir / "oracle.json",
            {"task_id": oid, "entry_point": ep, "libs": item["libs"], "test": item["test"]},
        )

        primary = item["libs"][0].split(".")[0] if item["libs"] else "stdlib"
        lib_counts[primary] += 1
        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": f"bigcodebench_nonhard:{primary}",
                "sourceGroup": item["sg"],
                "split": "train",
                "difficulty": "medium",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": shlex.join(["python3", "/verifier/verify_bcb.py", "/verifier/oracle.json", "/app/solution.py"]),
                "prompt": (
                    f"BigCodeBench Python Engineering ({oid}): Read `prompt.md` and implement `{ep}` in `/app/solution.py` "
                    "satisfying all specifications, library contracts, and edge cases. Test your code with Python before finishing."
                ),
                "tags": sorted({"bigcodebench", "python", "coding", *(lib.split(".")[0] for lib in item["libs"][:4])}),
                "packages": ["lang-python"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": item["sg"], "canonical_key": oid, "source": "bigcodebench_nonhard"})

    return tasks, ledger_entries, {
        "available": True,
        "eligible": len(eligible),
        "docker_gold_verified": len(passed_ids),
        "emitted": len(tasks),
        "by_primary_lib": dict(lib_counts.most_common(12)),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- Adapter 5: BIRD-SQL Train (Symlinked DBs!)


def _bird_sql_complexity_score(sql: str) -> int:
    up = sql.upper()
    score = 0
    join_cnt = up.count("JOIN ")
    if join_cnt > 0:
        score += 3 + min(6, 2 * join_cnt)
    if "LEFT JOIN" in up or "LEFT OUTER JOIN" in up:
        score += 2
    if re.search(r"\bIS\s+(?:NOT\s+)?NULL\b|\b(?:COALESCE|IFNULL|NULLIF)\s*\(", up):
        score += 3
    if re.search(r"\b(?:COUNT|SUM|AVG|MIN|MAX)\s*\(", up):
        score += 2
    if "CAST(" in up or "1.0" in up:
        score += 2
    if re.search(r"\bWITH\b", up):
        score += 4
    if "OVER (" in up or "OVER(" in up:
        score += 4
    if "HAVING " in up:
        score += 2
    if "CASE " in up:
        score += 2
    if "GROUP BY" in up:
        score += 2
    if up.count("SELECT ") >= 2:
        score += 3
    if "UNION" in up or "INTERSECT" in up or "EXCEPT" in up:
        score += 3
    return score


def stream_bird_sql_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_bird_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    hf_tmp: Path,
    bird_root: Path | None = None,
    max_db_mb: float = 500.0,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    resolved_bird = bird_root if bird_root is not None else broad.default_bird_root()
    if resolved_bird is None or not resolved_bird.is_dir():
        return [], [], {"available": False, "emitted": 0, "error": "bird_root not found"}
    db_dir = next((d for d in (resolved_bird / "train" / "train_databases", resolved_bird / "train_databases") if d.is_dir()), None)
    if db_dir is None:
        return [], [], {"available": False, "emitted": 0, "error": "train_databases not found"}

    pq_path = _download_file(
        "https://huggingface.co/datasets/xu3kev/BIRD-SQL-data-train/resolve/main/data/train-00000-of-00001-fe8894d41b7815be.parquet",
        hf_tmp / "bird_train.parquet",
    )
    table = pq.read_table(pq_path)

    by_db: dict[str, list[dict[str, Any]]] = defaultdict(list)
    skipped = Counter()
    for idx in range(table.num_rows):
        db_id = str(table["db_id"][idx].as_py() or "").strip()
        question = str(table["question"][idx].as_py() or "").strip()
        evidence = str(table["evidence"][idx].as_py() or "").strip()
        sql = str(table["SQL"][idx].as_py() or "").strip()
        if not db_id or not question or not sql:
            continue
        if db_id in excl.bird_dev_dbs or excl.match(db_id, f"bird-dev:{db_id}", f"bird-train:{db_id}:r{idx}"):
            skipped["excluded_dev_db"] += 1
            continue
        src_db = db_dir / db_id / f"{db_id}.sqlite"
        if not src_db.is_file():
            skipped["missing_local_db"] += 1
            continue
        if (src_db.stat().st_size / (1024 * 1024)) > max_db_mb:
            skipped["oversize_db"] += 1
            continue
        qhash = hashlib.sha1(f"{db_id}:{question}".encode()).hexdigest()[:10]
        tid = f"da_bird_{db_id}_{qhash}"
        sg = f"bird-train:{db_id}:{qhash}"
        if seen.is_seen(tid, sg, f"bird_train:{db_id}:{idx}"):
            skipped["seen"] += 1
            continue
        by_db[db_id].append(
            {
                "idx": idx,
                "db_id": db_id,
                "src_db": src_db,
                "question": question,
                "evidence": evidence,
                "sql": sql,
                "tid": tid,
                "sg": sg,
                "complexity": _bird_sql_complexity_score(sql),
            }
        )

    # Sort each DB's queries by SQL complexity (with deterministic jitter inside ties) so we pick rich queries across ALL ~68 DBs!
    for db_id, items in by_db.items():
        rng.shuffle(items)
        items.sort(key=lambda r: -r["complexity"])

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    db_counts = Counter()
    db_keys = sorted(by_db.keys())
    rng.shuffle(db_keys)
    pos = {k: 0 for k in db_keys}

    # Round-robin across ALL distinct non-dev DBs so every DB gets represented before any DB gets a 2nd/3rd task!
    while len(tasks) < quota:
        progressed = False
        for db_id in db_keys:
            if len(tasks) >= quota:
                break
            items = by_db[db_id]
            tries_this_db = 0
            while pos[db_id] < len(items) and tries_this_db < 6:
                cand = items[pos[db_id]]
                pos[db_id] += 1
                tries_this_db += 1
                gold_rows = broad._exec_readonly_sql(cand["src_db"], cand["sql"], timeout_s=1.5)
                if gold_rows is None:
                    skipped["sql_exec_error_or_timeout"] += 1
                    continue
                if len(gold_rows) == 0 or len(gold_rows) > 250:
                    skipped["empty_or_too_many_rows"] += 1
                    continue

                tid = cand["tid"]
                ws = ws_root / tid
                if ws.exists():
                    shutil.rmtree(ws)
                ws.mkdir(parents=True, exist_ok=True)
                # ALWAYS SYMLINK read-only SQLite DB (zero copy cost!).
                (ws / "database.sqlite").symlink_to(cand["src_db"].resolve())

                q_md = f"# BIRD-SQL Analytics Task — `{db_id}`\n\n## Question\n\n{cand['question']}\n"
                if cand["evidence"]:
                    q_md += f"\n## Domain Evidence / Hint\n\n{cand['evidence']}\n"
                q_md += (
                    "\n## Output Contract\n\n"
                    "Inspect `database.sqlite` (read-only) using `sqlite3` (`sqlite_master`, `PRAGMA table_info`, "
                    "`PRAGMA foreign_key_list`, sample rows) and write one single read-only SQLite `SELECT` / "
                    "`WITH ... SELECT` statement into `answer.sql`.\n"
                )
                (ws / "question.md").write_text(q_md, encoding="utf-8")
                (ws / "answer.sql").write_text("-- Write your read-only SQLite SELECT query here\n", encoding="utf-8")
                broad._git_init_workspace(ws, f"init bird sql train {tid}")

                ordered = bool(re.search(r"\bORDER\s+BY\b", cand["sql"], flags=re.I))
                oracle_file = oracle_dir / f"{tid}.json"
                _save_json(
                    oracle_file,
                    {
                        "db_id": db_id,
                        "gold_sql": cand["sql"],
                        "ordered": ordered,
                        "complexity": cand["complexity"],
                        "expected_rows": broad._normalize_sql_rows(gold_rows),
                    },
                )
                tasks.append(
                    {
                        "id": tid,
                        "domain": "data-analytics",
                        "taskFamily": f"bird_sqlite:{db_id}",
                        "sourceGroup": cand["sg"],
                        "split": "train",
                        "difficulty": "hard" if cand["complexity"] >= 6 else "medium",
                        "sandbox": "git",
                        "sourceDir": str(ws),
                        "verifierCommand": shlex.join([sys.executable, str(verify_bird_py), str(oracle_file), "answer.sql", "database.sqlite"]),
                        "prompt": (
                            f"BIRD-SQL analytics task on `{db_id}` (`database.sqlite`): Read `question.md`, inspect the "
                            "schema, foreign keys, NULLs, and sample rows of read-only `database.sqlite`, and write one "
                            "verified read-only SQLite query into `answer.sql`."
                        ),
                        "tags": ["sql", "sqlite", "bird", "data-analytics", db_id],
                        "packages": ["sql-sqlite-analytics"],
                    }
                )
                ledger_entries.append(
                    {"task_id": tid, "source_group": cand["sg"], "canonical_key": f"bird_train:{db_id}:{cand['idx']}", "source": "bird_sql_train"}
                )
                db_counts[db_id] += 1
                progressed = True
                break
        if not progressed:
            break

    assert set(db_counts.keys()).isdisjoint(excl.bird_dev_dbs), "BIRD dev DB contamination detected!"
    return tasks, ledger_entries, {
        "available": True,
        "distinct_dbs": len(db_counts),
        "emitted": len(tasks),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- Adapter 7 & 8: ContractNLI & SciFact Train


def stream_contractnli_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_contractnli_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    clauses_per_task: int = 5,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    data_dir = broad._resolve_contractnli_dir(broad.default_contractnli_root())
    if quota <= 0 or data_dir is None:
        return [], [], {"available": False, "emitted": 0}
    train_payload = json.loads((data_dir / "train.json").read_text(encoding="utf-8"))
    test_payload = json.loads((data_dir / "test.json").read_text(encoding="utf-8"))
    labels_meta = train_payload["labels"]

    all_test_ids = {int(d["id"]) for d in test_payload["documents"]} | set(excl.contractnli_test_doc_ids)
    test_dedup_meta = [(broad._norm_prefix(d["text"]), broad._word_shingles(d["text"])) for d in test_payload["documents"]]

    skipped = Counter()
    eligible: list[dict[str, Any]] = []
    for d in train_payload["documents"]:
        doc_id = int(d["id"])
        tid = f"le_nda_train_doc{doc_id}"
        sg = f"contractnli:train:doc:{doc_id}"
        canon = f"contractnli:doc:{doc_id}"
        if doc_id in all_test_ids or excl.match(tid, sg, f"contractnli:holdout:doc:{doc_id}", canon):
            skipped["excluded_test_doc"] += 1
            continue
        if seen.is_seen(tid, sg, canon):
            skipped["seen"] += 1
            continue
        if broad._is_near_duplicate(d, test_dedup_meta):
            skipped["near_duplicate_of_test"] += 1
            continue
        eligible.append(d)

    rng.shuffle(eligible)
    # Prefer contracts with contradictions & moderate length first.
    eligible.sort(
        key=lambda d: (
            0 if any(v["choice"] == "Contradiction" for v in d["annotation_sets"][0]["annotations"].values()) else 1,
            0 if 2500 <= len(d["text"]) <= 20000 else 1,
        )
    )

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    for doc in eligible[:quota]:
        doc_id = int(doc["id"])
        text = str(doc["text"])
        spans_payload = [
            {"span_id": si, "start": int(a), "end": int(b), "text": text[int(a) : int(b)]}
            for si, (a, b) in enumerate(doc["spans"])
        ]
        selected_clauses = broad._select_balanced_clauses(doc, clauses_per_task=clauses_per_task)
        ann = doc["annotation_sets"][0]["annotations"]
        hypotheses_payload = [
            {
                "clause_id": cid,
                "short_description": str(labels_meta[cid]["short_description"]),
                "hypothesis": str(labels_meta[cid]["hypothesis"]),
            }
            for cid in selected_clauses
        ]
        oracle_clauses = {
            cid: {
                "label": broad.CONTRACTNLI_CHOICE_MAP[ann[cid]["choice"]],
                "evidence_spans": [int(x) for x in (ann[cid].get("spans") or [])],
            }
            for cid in selected_clauses
        }
        tid = f"le_nda_train_doc{doc_id}"
        sg = f"contractnli:train:doc:{doc_id}"
        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "nda.txt").write_text(text + "\n", encoding="utf-8")
        _save_json(ws / "spans.json", spans_payload)
        _save_json(ws / "hypotheses.json", hypotheses_payload)
        (ws / "README.md").write_text(
            f"# NDA Clause Audit (doc_id={doc_id})\n\n"
            "Audit every hypothesis in `hypotheses.json` against `nda.txt` and `spans.json`.\n"
            "Write `audit.json` as `{\"doc_id\": ..., \"verdicts\": {\"nda-X\": {\"label\": \"entailed\"|\"contradicted\"|\"not_mentioned\", \"evidence_spans\": [...]}}}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init contractnli train {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"doc_id": doc_id, "num_spans": len(spans_payload), "clauses": oracle_clauses})
        tasks.append(
            {
                "id": tid,
                "domain": "legal-evidence",
                "taskFamily": "contractnli:nda_clause_audit",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "medium",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_contractnli_py), str(oracle_file), "audit.json"]),
                "prompt": (
                    f"ContractNLI NDA clause audit (doc_id={doc_id}, {len(selected_clauses)} clauses): "
                    "Read `hypotheses.json`, `spans.json`, and `nda.txt`. Adjudicate every clause as `entailed`, "
                    "`contradicted`, or `not_mentioned`, cite exact integer `span_id`s from `spans.json` (or `[]` for "
                    "`not_mentioned`), and write `audit.json`."
                ),
                "tags": ["legal", "contract", "nda", "contractnli", "citations"],
                "packages": ["legal-contract-nda"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": f"contractnli:doc:{doc_id}", "source": "contractnli_train"})

    return tasks, ledger_entries, {"available": True, "eligible": len(eligible), "emitted": len(tasks), "skipped": dict(skipped)}


def stream_scifact_train(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_evidence_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    claims_per_task: int = 3,
    docs_per_packet: int = 8,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    data_dir = broad._resolve_scifact_dir(broad.default_evidence_root())
    if quota <= 0 or data_dir is None:
        return [], [], {"available": False, "emitted": 0}

    corpus: dict[int, dict[str, Any]] = {}
    with (data_dir / "corpus.jsonl").open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            obj = json.loads(line)
            did = int(obj["doc_id"])
            corpus[did] = {"doc_id": did, "title": str(obj.get("title") or ""), "abstract": [str(s) for s in (obj.get("abstract") or [])]}

    def load_claims(p: Path) -> list[dict[str, Any]]:
        out = []
        with p.open("r", encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                row = json.loads(line)
                lbl = broad._extract_scifact_claim_label(row)
                if lbl == "AMBIGUOUS":
                    continue
                dids = broad._claim_doc_ids(row)
                if not dids or not all(d in corpus for d in dids):
                    continue
                row["_label"] = lbl
                row["_doc_ids"] = dids
                out.append(row)
        return out

    dev_claims = load_claims(data_dir / "claims_dev.jsonl")
    reserved_docs: set[int] = set(excl.scifact_dev_doc_ids)
    for c in dev_claims:
        reserved_docs.update(c["_doc_ids"])

    skipped = Counter()
    by_lbl: dict[str, list[dict[str, Any]]] = {"SUPPORT": [], "CONTRADICT": [], "NOT_ENOUGH_INFO": []}
    train_reserved_docs: set[int] = set()
    for c in load_claims(data_dir / "claims_train.jsonl"):
        cid = int(c["id"])
        if not c["_doc_ids"].isdisjoint(reserved_docs):
            skipped["dev_doc_overlap"] += 1
            continue
        if excl.match(f"scifact:claim:{cid}", f"scifact:train:claim:{cid}") or seen.is_seen(f"scifact:claim:{cid}"):
            skipped["seen_or_excluded"] += 1
            continue
        by_lbl[c["_label"]].append(c)
        train_reserved_docs.update(c["_doc_ids"])

    for grp in by_lbl.values():
        rng.shuffle(grp)

    distractors = sorted(set(corpus.keys()) - reserved_docs - train_reserved_docs)
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    cursors = {"SUPPORT": 0, "CONTRADICT": 0, "NOT_ENOUGH_INFO": 0}
    lbl_cycle = ["SUPPORT", "CONTRADICT", "NOT_ENOUGH_INFO"]

    for pi in range(quota):
        chosen: list[dict[str, Any]] = []
        for li in range(claims_per_task):
            lbl = lbl_cycle[(pi + li) % len(lbl_cycle)]
            pool = by_lbl[lbl]
            if cursors[lbl] < len(pool):
                chosen.append(pool[cursors[lbl]])
                cursors[lbl] += 1
        if len(chosen) < claims_per_task:
            # Fallback to any remaining label pool to avoid premature stop.
            for lbl in lbl_cycle:
                while len(chosen) < claims_per_task and cursors[lbl] < len(by_lbl[lbl]):
                    chosen.append(by_lbl[lbl][cursors[lbl]])
                    cursors[lbl] += 1
        if len(chosen) < claims_per_task:
            break

        cids_str = "_".join(str(int(c["id"])) for c in chosen)
        tid = f"le_sf_train_{hashlib.sha1(cids_str.encode()).hexdigest()[:10]}"
        sg = f"scifact:train:pkt:{cids_str}"
        if seen.is_seen(tid, sg):
            continue

        packet_docs: set[int] = set()
        for c in chosen:
            packet_docs.update(c["_doc_ids"])
        need_d = max(0, docs_per_packet - len(packet_docs))
        if need_d > 0 and distractors:
            avail = [d for d in distractors if d not in packet_docs]
            if avail:
                packet_docs.update(rng.sample(avail, k=min(need_d, len(avail))))

        assert packet_docs.isdisjoint(reserved_docs), "SciFact dev doc leak detected!"
        ordered_docs = [corpus[d] for d in sorted(packet_docs)]
        claims_payload = [{"claim_id": int(c["id"]), "claim": str(c["claim"])} for c in chosen]
        oracle_claims = {str(c["id"]): {"label": c["_label"], "evidence": c.get("evidence") or {}} for c in chosen}
        doc_sent_counts = {str(d["doc_id"]): len(d["abstract"]) for d in ordered_docs}

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        _save_json(ws / "claims.json", claims_payload)
        _save_json(ws / "corpus_subset.json", ordered_docs)
        (ws / "README.md").write_text(
            f"# Multi-Document Scientific Claim Verification ({tid})\n\n"
            f"Verify the {len(claims_payload)} claims in `claims.json` against the {len(ordered_docs)} research abstracts in `corpus_subset.json`.\n"
            "Write `verdicts.json` as `{\"verdicts\": [{\"claim_id\": ..., \"label\": \"SUPPORT\"|\"CONTRADICT\"|\"NOT_ENOUGH_INFO\", \"evidence\": [{\"doc_id\": ..., \"sentences\": [0, 2]}]}]}`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init scifact train {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"claims": oracle_claims, "doc_sentence_counts": doc_sent_counts})
        tasks.append(
            {
                "id": tid,
                "domain": "legal-evidence",
                "taskFamily": "scifact:multi_doc_evidence_synthesis",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "medium",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_evidence_py), str(oracle_file), "verdicts.json"]),
                "prompt": (
                    f"Multi-document scientific evidence synthesis ({tid}, {len(claims_payload)} claims across "
                    f"{len(ordered_docs)} abstracts): Read `claims.json` and `corpus_subset.json`, adjudicate each "
                    "claim (`SUPPORT`, `CONTRADICT`, or `NOT_ENOUGH_INFO`) with exact `{doc_id, sentences}` citations "
                    "(or `[]` for `NOT_ENOUGH_INFO`), and write `verdicts.json`."
                ),
                "tags": ["evidence", "scifact", "fact-verification", "multi-doc", "citations"],
                "packages": ["research-evidence-synthesis"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": f"scifact:claim:{int(chosen[0]['id'])}", "source": "scifact_train"})
        for c in chosen[1:]:
            ledger_entries.append({"task_id": f"{tid}_c{c['id']}", "source_group": sg, "canonical_key": f"scifact:claim:{int(c['id'])}", "source": "scifact_train"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- Adapter 9 & 10: Deep Research & Strict Multi-Doc


def stream_deep_research_and_multidoc(
    *,
    quota_deep_research: int,
    quota_strict_multidoc: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_qa_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    rng: random.Random,
    deep_research_jsonl: Path = resolve_logical_path(
        "data_nvme", "rl-tasks-new-20261206-v2", "deep-research", "train.jsonl"
    ),
    strict_multidoc_jsonl: Path = resolve_logical_path(
        "data_nvme", "rl-tasks-new-20261209-v4", "strict-multidoc", "raw.jsonl"
    ),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    stats: dict[str, Any] = {"deep_research": 0, "strict_multidoc": 0, "skipped": {}}
    skipped = Counter()

    # 9. Deep Research (BrowseComp-Plus + LongBench-v2)
    if quota_deep_research > 0 and deep_research_jsonl.is_file():
        by_fam: dict[str, list[dict[str, Any]]] = defaultdict(list)
        with deep_research_jsonl.open("r", encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                row = json.loads(line)
                if str(row.get("split") or "train").lower() != "train":
                    continue
                rid = str(row.get("id") or "")
                sgs = [str(g) for g in (row.get("source_groups") or []) if g]
                sids = [str(x) for x in (row.get("source_ids") or []) if x]
                if excl.match(rid, *sgs, *sids):
                    skipped["dr_excluded"] += 1
                    continue
                # Deduplicate across json/neuralese shapes using upstream source_group!
                canon = next((g for g in sgs if g.startswith(("browsecomp", "longbench"))), rid)
                if seen.is_seen(rid, canon):
                    skipped["dr_seen"] += 1
                    continue
                by_fam[str(row.get("family") or "deep_research")].append({**row, "_canon": canon})

        used_canons: set[str] = set()
        picked: list[dict[str, Any]] = []
        for grp in by_fam.values():
            rng.shuffle(grp)
        fkeys = sorted(by_fam.keys())
        pos = {k: 0 for k in fkeys}
        while len(picked) < quota_deep_research:
            progressed = False
            for k in fkeys:
                while pos[k] < len(by_fam[k]):
                    row = by_fam[k][pos[k]]
                    pos[k] += 1
                    if row["_canon"] in used_canons:
                        continue
                    sem = row.get("semantics") or {}
                    docs = _extract_ts_json_const(str((sem.get("services") or {}).get("research_corpus", "")), "DOCS")
                    if not isinstance(docs, list) or not docs:
                        continue
                    if sum(len(str(d.get("text", ""))) for d in docs) > 220_000:
                        skipped["dr_oversize"] += 1
                        continue
                    used_canons.add(row["_canon"])
                    picked.append({**row, "_docs": docs})
                    progressed = True
                    break
                if len(picked) >= quota_deep_research:
                    break
            if not progressed:
                break

        for row in picked:
            rid = str(row["id"])
            canon = str(row["_canon"])
            sem = row["semantics"]
            inputs = sem.get("inputs") or {}
            docs = row["_docs"]
            digest = hashlib.sha1(rid.encode()).hexdigest()[:10]
            tid = f"ko_research_{digest}"
            sg = f"deep-research:{canon}"
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            (ws / "corpus").mkdir(parents=True, exist_ok=True)
            index_rows = []
            for d in docs:
                did = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(d.get("doc_id") or "doc"))
                fname = f"{did}.txt"
                (ws / "corpus" / fname).write_text(f"# {d.get('title', '')}\n\n{d.get('text', '')}\n", encoding="utf-8")
                index_rows.append({"doc_id": d.get("doc_id"), "title": d.get("title", ""), "file": f"corpus/{fname}", "chars": len(str(d.get("text", "")))})
            _save_json(ws / "corpus" / "index.json", index_rows)
            _save_json(ws / "question.json", inputs)
            is_mc = isinstance(inputs.get("options"), dict) and bool(inputs.get("options"))
            (ws / "BRIEF.md").write_text(
                f"# Deep Research Multi-Document Synthesis ({tid})\n\n"
                f"Question: {inputs.get('question', '')}\n\n"
                + (f"Options:\n```json\n{json.dumps(inputs['options'], indent=2)}\n```\n\n" if is_mc else "")
                + f"Inspect the {len(docs)} documents indexed in `corpus/index.json` (under `corpus/`).\n"
                + (
                    "Write `answer.json` as `{\"answer\": \"A\"|\"B\"|\"C\"|\"D\"}`.\n"
                    if is_mc
                    else "Write `answer.json` as `{\"answer\": \"<exact concise answer phrase>\"}`.\n"
                ),
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init deep research {tid}")

            oracle_file = oracle_dir / f"{tid}.json"
            _save_json(oracle_file, {"id": rid, "expected": sem["expected"], "oracle": sem.get("oracle", "exact")})
            subfam = "longbench_v2" if "longbench" in str(row.get("family", "")) else "browsecomp_plus"
            tasks.append(
                {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": f"deep_research:{subfam}",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_qa_py), str(oracle_file), "answer.json"]),
                    "prompt": (
                        f"Deep-research multi-document task ({subfam}, {len(docs)} docs): Read `BRIEF.md` and "
                        "`corpus/index.json`, programmatically search/inspect relevant documents under `corpus/`, "
                        "cross-verify facts across documents, and write the exact answer to `answer.json`."
                    ),
                    "tags": ["knowledge-operations", "deep-research", subfam, "multi-doc", "context-folding"],
                    "packages": ["data-catalog-curation"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": canon, "source": "deep_research"})
            stats["deep_research"] += 1

    # 10. Strict Multi-Doc (MuSiQue 2/3/4-hop, DROP, QuALITY)
    if quota_strict_multidoc > 0 and strict_multidoc_jsonl.is_file():
        by_fam = defaultdict(list)
        with strict_multidoc_jsonl.open("r", encoding="utf-8") as fh:
            for line in fh:
                if not line.strip():
                    continue
                row = json.loads(line)
                if str(row.get("split") or "train").lower() != "train":
                    continue
                rid = str(row.get("id") or "")
                sgs = [str(g) for g in (row.get("source_groups") or []) if g]
                sids = [str(x) for x in (row.get("source_ids") or []) if x]
                if excl.match(rid, *sgs, *sids):
                    skipped["md_excluded"] += 1
                    continue
                canon = next((g for g in sgs if g.startswith("ext-unit:")), rid)
                if seen.is_seen(rid, canon):
                    skipped["md_seen"] += 1
                    continue
                by_fam[str(row.get("family") or "multidoc")].append({**row, "_canon": canon})

        for grp in by_fam.values():
            rng.shuffle(grp)
        fkeys = sorted(by_fam.keys())
        pos = {k: 0 for k in fkeys}
        picked = []
        used_canons = set()
        while len(picked) < quota_strict_multidoc:
            progressed = False
            for k in fkeys:
                while pos[k] < len(by_fam[k]):
                    row = by_fam[k][pos[k]]
                    pos[k] += 1
                    if row["_canon"] in used_canons:
                        continue
                    sem = row.get("semantics") or {}
                    chunks = _extract_ts_json_const(str((sem.get("services") or {}).get("doc_chunk", "")), "CHUNKS")
                    if not isinstance(chunks, dict) or not chunks:
                        continue
                    used_canons.add(row["_canon"])
                    picked.append({**row, "_chunks": chunks})
                    progressed = True
                    break
                if len(picked) >= quota_strict_multidoc:
                    break
            if not progressed:
                break

        for row in picked:
            rid = str(row["id"])
            canon = str(row["_canon"])
            sem = row["semantics"]
            inputs = sem.get("inputs") or {}
            chunks = row["_chunks"]
            digest = hashlib.sha1(rid.encode()).hexdigest()[:10]
            tid = f"ko_multidoc_{digest}"
            sg = f"strict-multidoc:{canon}"
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            (ws / "docs").mkdir(parents=True, exist_ok=True)
            for cid, ctext in chunks.items():
                fname = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(cid)) + ".txt"
                (ws / "docs" / fname).write_text(str(ctext) + "\n", encoding="utf-8")
            _save_json(ws / "question.json", inputs)
            (ws / "BRIEF.md").write_text(
                f"# Multi-Hop Document Reasoning ({tid})\n\n"
                f"Question: {inputs.get('question', '')}\n\n"
                f"Inspect all {len(chunks)} isolated document chunks under `docs/`, chain the intermediate facts "
                "across chunks carefully, and write the exact short answer phrase to `answer.json` as "
                "`{\"answer\": \"...\"}`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init strict multidoc {tid}")

            oracle_file = oracle_dir / f"{tid}.json"
            _save_json(oracle_file, {"id": rid, "expected": sem["expected"], "oracle": sem.get("oracle", "exact")})
            fam_short = str(row.get("family") or "multidoc").removeprefix("ext_strict_multidoc_neuralese_")
            tasks.append(
                {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": f"strict_multidoc:{fam_short}",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_qa_py), str(oracle_file), "answer.json"]),
                    "prompt": (
                        f"Multi-hop multi-document reasoning ({fam_short}, {len(chunks)} chunks): Read `BRIEF.md`, "
                        "inspect the chunks under `docs/`, resolve all intermediate hops faithfully, and write the "
                        "exact short answer to `answer.json`."
                    ),
                    "tags": ["knowledge-operations", "multi-hop", "multi-doc", "context-folding", fam_short],
                    "packages": ["data-catalog-curation"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": canon, "source": "strict_multidoc"})
            stats["strict_multidoc"] += 1

    stats["skipped"] = dict(skipped)
    return tasks, ledger_entries, stats


# --------------------------------------------------------------------------- Adapter 11 & 12: Entity Matching + OOLONG Validation


def _default_entity_root() -> Path | None:
    env_dir = os.environ.get("NATLANG_ENTITY_MATCHING_ROOT")
    if env_dir:
        return Path(env_dir)
    for cand in (resolve_logical_path("data_hdd", "benchmarks", "entity-matching"),):
        if cand.is_dir():
            return cand
    return None


def _load_csv_by_id(path: Path) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    with path.open(encoding="utf-8", errors="replace", newline="") as fh:
        for row in csv.DictReader(fh):
            rid = str(row.get("id") or "").strip()
            if rid:
                out[rid] = {k: str(v or "") for k, v in row.items()}
    return out


def stream_entity_matching(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_em_py: Path,
    excl: ExclusionIndex,
    seen: SeenLedger,
    pairs_per_task: int = 16,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    root = _default_entity_root()
    if quota <= 0 or root is None:
        return [], [], {"available": False, "emitted": 0}

    per_ds = max(1, quota // 3)
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    ds_counts = Counter()

    # 1. amazon-google & abt-buy (train.csv ONLY!)
    for ds_name, sub in (("amazon-google", root / "amazon-google"), ("abt-buy", root / "abt-buy" / "exp_data")):
        if not (sub / "tableA.csv").is_file() or not (sub / "train.csv").is_file():
            continue
        table_a = _load_csv_by_id(sub / "tableA.csv")
        table_b = _load_csv_by_id(sub / "tableB.csv")
        pos_rows, neg_rows = [], []
        with (sub / "train.csv").open(encoding="utf-8", errors="replace", newline="") as fh:
            for row in csv.DictReader(fh):
                la, rb = str(row.get("ltable_id") or "").strip(), str(row.get("rtable_id") or "").strip()
                lbl = str(row.get("label") or "0").strip() == "1"
                if la in table_a and rb in table_b:
                    (pos_rows if lbl else neg_rows).append((la, rb, lbl))
        pos_per = max(2, pairs_per_task // 4)
        neg_per = pairs_per_task - pos_per
        max_chunks = min(len(pos_rows) // pos_per, len(neg_rows) // neg_per)
        emitted_ds = 0
        for ci in range(max_chunks):
            if emitted_ds >= per_ds:
                break
            tid = f"cf_em_{ds_name.replace('-', '_')}_train_{ci:03d}"
            sg = f"entity-matching:{ds_name}:train:{ci:03d}"
            if excl.match(tid, sg) or seen.is_seen(tid, sg):
                continue
            chunk = pos_rows[ci * pos_per : (ci + 1) * pos_per] + neg_rows[ci * neg_per : (ci + 1) * neg_per]
            pairs_payload = []
            labels_map = {}
            for pi, (la, rb, lbl) in enumerate(chunk):
                pid = f"p{pi:02d}"
                pairs_payload.append({"pair_id": pid, "left": table_a[la], "right": table_b[rb]})
                labels_map[pid] = lbl
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            _save_json(ws / "pairs.json", pairs_payload)
            (ws / "README.md").write_text(
                f"# Entity Matching Batch ({ds_name})\n\n"
                f"Decide for all {len(pairs_payload)} pairs in `pairs.json` whether `left` and `right` refer to the same product.\n"
                "Write `predictions.json` as `[{\"pair_id\": \"p00\", \"match\": true|false}, ...]`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init entity matching {tid}")
            oracle_file = oracle_dir / f"{tid}.json"
            _save_json(oracle_file, {"labels": labels_map})
            tasks.append(
                {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": f"context_folding:entity_matching:{ds_name}",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "medium",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_em_py), str(oracle_file), "predictions.json", "0.80"]),
                    "prompt": (
                        f"Entity matching task ({ds_name}, {len(pairs_payload)} pairs): Inspect `pairs.json`, "
                        "normalize product names/brands/models/prices programmatically, resolve ambiguous pairs, and "
                        "write `predictions.json` covering every `pair_id`."
                    ),
                    "tags": ["catalog", "entity-matching", "dedup", "context-folding", ds_name],
                    "packages": ["data-catalog-curation"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "entity_matching"})
            emitted_ds += 1
            ds_counts[ds_name] += 1

    # 2. wdc-hard/train_small (real hard-negative product entity matching!)
    wdc_path = root / "wdc-hard" / "wdcproducts80cc20rnd000un_train_small.json.gz"
    if wdc_path.is_file():
        pos_w, hard_neg_w, neg_w = [], [], []
        with gzip.open(wdc_path, "rt", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                if not line.strip():
                    continue
                obj = json.loads(line)
                left = {k.removesuffix("_left"): obj.get(k) for k in ("id_left", "brand_left", "title_left", "description_left", "price_left", "priceCurrency_left")}
                right = {k.removesuffix("_right"): obj.get(k) for k in ("id_right", "brand_right", "title_right", "description_right", "price_right", "priceCurrency_right")}
                lbl = int(obj.get("label", 0)) == 1
                rec = (left, right, lbl)
                if lbl:
                    pos_w.append(rec)
                elif obj.get("is_hard_negative"):
                    hard_neg_w.append(rec)
                else:
                    neg_w.append(rec)
        all_negs = hard_neg_w + neg_w
        pos_per = max(2, pairs_per_task // 4)
        neg_per = pairs_per_task - pos_per
        max_chunks = min(len(pos_w) // pos_per, len(all_negs) // neg_per)
        need_wdc = max(per_ds, quota - len(tasks))
        emitted_w = 0
        for ci in range(max_chunks):
            if emitted_w >= need_wdc:
                break
            tid = f"cf_em_wdc_hard_train_{ci:03d}"
            sg = f"entity-matching:wdc-hard:train:{ci:03d}"
            if excl.match(tid, sg) or seen.is_seen(tid, sg):
                continue
            chunk = pos_w[ci * pos_per : (ci + 1) * pos_per] + all_negs[ci * neg_per : (ci + 1) * neg_per]
            pairs_payload = []
            labels_map = {}
            for pi, (left, right, lbl) in enumerate(chunk):
                pid = f"p{pi:02d}"
                pairs_payload.append({"pair_id": pid, "left": left, "right": right})
                labels_map[pid] = lbl
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            _save_json(ws / "pairs.json", pairs_payload)
            (ws / "README.md").write_text(
                "# Hard-Negative Entity Matching Batch (WDC-Products)\n\n"
                f"Decide for all {len(pairs_payload)} pairs in `pairs.json` whether `left` and `right` are the exact same product (watch for near-identical model/edition hard negatives).\n"
                "Write `predictions.json` as `[{\"pair_id\": \"p00\", \"match\": true|false}, ...]`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init wdc-hard entity matching {tid}")
            oracle_file = oracle_dir / f"{tid}.json"
            _save_json(oracle_file, {"labels": labels_map})
            tasks.append(
                {
                    "id": tid,
                    "domain": "knowledge-operations",
                    "taskFamily": "context_folding:entity_matching:wdc-hard",
                    "sourceGroup": sg,
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "git",
                    "sourceDir": str(ws),
                    "verifierCommand": shlex.join([sys.executable, str(verify_em_py), str(oracle_file), "predictions.json", "0.80"]),
                    "prompt": (
                        f"Hard-negative entity matching task (WDC-Products, {len(pairs_payload)} pairs): Inspect `pairs.json`, "
                        "carefully distinguish subtle edition/size/SKU differences among hard negatives, and write "
                        "`predictions.json` covering every `pair_id`."
                    ),
                    "tags": ["catalog", "entity-matching", "hard-negative", "context-folding", "wdc-hard"],
                    "packages": ["data-catalog-curation"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "entity_matching"})
            emitted_w += 1
            ds_counts["wdc-hard"] += 1

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "by_dataset": dict(ds_counts)}


# --------------------------------------------------------------------------- Cold-Workspace Preflight Checker


def run_preflight_sample(
    tasks: list[dict[str, Any]],
    per_source: int = 1,
    docker_image: str = DEFAULT_DOCKER_IMAGE,
) -> dict[str, Any]:
    """Run live cold-workspace verifier preflight on a sample from EVERY task family/source."""
    by_family: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for t in tasks:
        parts = str(t.get("taskFamily") or "unknown").split(":")
        # Keep distinct subfamilies like openthoughts_rl:nl2bash vs openthoughts_rl:pymethods2test separate!
        fam_bucket = (
            ":".join(parts[:2])
            if parts[0] in (
                "openthoughts_rl", "real_repo", "deep_research", "dolci_rl",
                "polyglot_js", "polyglot_cpp", "synth_long_context",
                "prime_code", "lexglue", "tatqa", "musique_multihop", "hotpotqa_multihop",
            )
            else parts[0]
        )
        by_family[fam_bucket].append(t)

    results: list[dict[str, Any]] = []
    passed = 0
    failed = 0
    for fam in sorted(by_family.keys()):
        for task in by_family[fam][:per_source]:
            ver_cmd = task.get("verifierCommand")
            assert isinstance(ver_cmd, str) and ver_cmd.strip(), f"Non-string verifierCommand on {task['id']}"
            sandbox = str(task.get("sandbox") or "git")
            ws = Path(task["sourceDir"])
            t0 = time.monotonic()
            if sandbox == "docker":
                img = str(task.get("dockerImage") or docker_image)
                vdir = Path(task["verifierDir"])
                cworkdir = str(task.get("containerWorkdir") or "/app")
                proc = subprocess.run(
                    [
                        "docker", "run", "--rm", "--network=none",
                        "-v", f"{ws}:{cworkdir}:ro",
                        "-v", f"{vdir}:/verifier:ro",
                        "-w", cworkdir,
                        img, "bash", "-lc", ver_cmd,
                    ],
                    capture_output=True,
                    text=True,
                    timeout=45,
                    check=False,
                )
            else:
                proc = subprocess.run(
                    ["bash", "-lc", ver_cmd],
                    cwd=str(ws),
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=False,
                )
            dur_ms = int((time.monotonic() - t0) * 1000)
            # Cold workspace MUST exit non-zero and NOT 127 (command not found)!
            ok = (proc.returncode != 0) and (proc.returncode != 127)
            if ok:
                passed += 1
            else:
                failed += 1
            results.append(
                {
                    "task_id": task["id"],
                    "family_bucket": fam,
                    "domain": task["domain"],
                    "sandbox": sandbox,
                    "exit_code": proc.returncode,
                    "cold_preflight_ok": ok,
                    "duration_ms": dur_ms,
                    "output_preview": (proc.stdout or proc.stderr or "").strip()[:200],
                }
            )
    return {"checked": len(results), "passed": passed, "failed": failed, "results": results}


# --------------------------------------------------------------------------- Batch Orchestrator


def materialize_next_batch(
    *,
    stream_root: Path,
    batch_id: str | None = None,
    quotas: dict[str, int] | None = None,
    docker_image: str = DEFAULT_DOCKER_IMAGE,
    seed: int = 20261220,
    seed_prior_pools: bool = True,
    prior_pool_paths: list[Path] | None = None,
    preflight_per_family: int = 1,
    terminal_lego_min_difficulty: str = "medium",
    game_arenas_mutated_count: int = 0,
) -> dict[str, Any]:
    stream_root = stream_root.resolve()
    stream_root.mkdir(parents=True, exist_ok=True)
    cursor_path = stream_root / "cursor.json"
    ledger_path = stream_root / "seen_task_ids.jsonl"
    verifiers_dir = stream_root / "_verifiers"

    cursor = json.loads(cursor_path.read_text(encoding="utf-8")) if cursor_path.is_file() else {
        "batch_seq": 0,
        "terminal_lego_offset": 2050,
        "total_emitted": 0,
        "batches": [],
    }
    next_seq = int(cursor.get("batch_seq", 0)) + 1
    eff_batch_id = batch_id or f"batch-{next_seq:04d}"
    batch_dir = stream_root / eff_batch_id
    ws_root = batch_dir / "workspaces"
    oracle_dir = batch_dir / "_oracle"
    ws_root.mkdir(parents=True, exist_ok=True)
    oracle_dir.mkdir(parents=True, exist_ok=True)

    excl = ExclusionIndex()
    seen = SeenLedger(ledger_path)
    seeded_prior = 0
    if seed_prior_pools and next_seq == 1:
        pools = prior_pool_paths if prior_pool_paths is not None else list(DEFAULT_PRIOR_POOLS)
        seeded_prior = seen.seed_from_task_files(pools)

    verifiers = _write_shared_verifiers(verifiers_dir)
    q = dict(DEFAULT_QUOTAS)
    if quotas:
        for k, v in quotas.items():
            if k in DISALLOWED_BENCHMARK_SOURCES and int(v) > 0:
                raise ValueError(
                    f"Source {k!r} is disallowed from training streams (benchmark-scored / test-only split): "
                    "shift quota to verified train-only pools."
                )
        q.update(quotas)
    rng = random.Random(seed + next_seq * 9973)

    all_tasks: list[dict[str, Any]] = []
    all_ledger: list[dict[str, Any]] = []
    source_stats: dict[str, Any] = {}
    next_tl_offset = int(cursor.get("terminal_lego_offset", 2050))

    with tempfile.TemporaryDirectory(prefix="natlang_stream_hf_") as hf_tmp_str:
        hf_tmp = Path(hf_tmp_str)
        os.environ["HF_HUB_CACHE"] = str(hf_tmp / "hub_cache")

        # 1. Local Real-Repo Impact Triage
        t, l, st = stream_repo_impact_triage(
            quota=q.get("repo_impact_triage", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verifier_py=verifiers["repo_triage"],
            excl=excl,
            seen=seen,
            rng=rng,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["repo_impact_triage"] = st
        print(f"[stream] repo_impact_triage: {len(t)} tasks", flush=True)

        # 2. Local Real-Repo Tracing
        t, l, st = stream_real_repo_tracing(
            quota=q.get("real_repo_tracing", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verifier_py=verifiers["repo_tracing"],
            excl=excl,
            seen=seen,
            rng=rng,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["real_repo_tracing"] = st
        print(f"[stream] real_repo_tracing: {len(t)} tasks", flush=True)

        # 3. PrimeIntellect/Terminal-Lego-15k (continual offset cursor!)
        t, l, st, next_tl_offset = stream_terminal_lego(
            quota=q.get("terminal_lego", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            start_offset=next_tl_offset,
            min_difficulty=terminal_lego_min_difficulty,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["terminal_lego"] = st
        print(f"[stream] terminal_lego: {len(t)} tasks (next_offset={next_tl_offset})", flush=True)

        # 3B. OpenThoughts-Agent-RL-5K (pymethods2test, Docker gold-verified!)
        t, l, st = stream_openthoughts_pymethods2test(
            quota=q.get("openthoughts_pymethods2test", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["openthoughts_pymethods2test"] = st
        print(f"[stream] openthoughts_pymethods2test: {len(t)} tasks", flush=True)

        # 3C. OpenThoughts-Agent-v1-RL (nl2bash terminal automation, Docker solve.sh-verified!)
        t, l, st = stream_openthoughts_nl2bash(
            quota=q.get("openthoughts_nl2bash", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_nl2bash_py=verifiers["ot_nl2bash"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["openthoughts_nl2bash"] = st
        print(f"[stream] openthoughts_nl2bash: {len(t)} tasks", flush=True)

        # 4. BigCodeBench Non-Hard (Docker gold-verified!)
        t, l, st = stream_bigcodebench_nonhard(
            quota=q.get("bigcodebench_nonhard", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_bcb_py=verifiers["bcb"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["bigcodebench_nonhard"] = st
        print(f"[stream] bigcodebench_nonhard: {len(t)} tasks", flush=True)

        # 5. BIRD-SQL Train (real human queries + symlinked DBs across ~68 non-dev DBs!)
        t, l, st = stream_bird_sql_train(
            quota=q.get("bird_sql_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_bird_py=verifiers["bird_sql"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["bird_sql_train"] = st
        print(f"[stream] bird_sql_train: {len(t)} tasks ({st.get('distinct_dbs', 0)} DBs)", flush=True)

        # 7. ContractNLI Train
        t, l, st = stream_contractnli_train(
            quota=q.get("contractnli_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_contractnli_py=verifiers["contractnli"],
            excl=excl,
            seen=seen,
            rng=rng,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["contractnli_train"] = st
        print(f"[stream] contractnli_train: {len(t)} tasks", flush=True)

        # 8. SciFact Train
        t, l, st = stream_scifact_train(
            quota=q.get("scifact_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_evidence_py=verifiers["evidence"],
            excl=excl,
            seen=seen,
            rng=rng,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["scifact_train"] = st
        print(f"[stream] scifact_train: {len(t)} tasks", flush=True)

        # 9 & 10. Deep Research & Strict Multi-Doc
        t, l, st = stream_deep_research_and_multidoc(
            quota_deep_research=q.get("deep_research", 0),
            quota_strict_multidoc=q.get("strict_multidoc", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_qa_py=verifiers["multidoc_qa"],
            excl=excl,
            seen=seen,
            rng=rng,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["deep_research_and_multidoc"] = st
        print(f"[stream] deep_research+strict_multidoc: {len(t)} tasks", flush=True)

        # 11. Entity Matching (amazon-google, abt-buy, wdc-hard)
        t, l, st = stream_entity_matching(
            quota=q.get("entity_matching", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_em_py=verifiers["entity_matching"],
            excl=excl,
            seen=seen,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["entity_matching"] = st
        print(f"[stream] entity_matching: {len(t)} tasks", flush=True)

        # 12. AllenAI Dolci-Instruct-RL (Python code with exact assert suites)
        t, l, st = allenai.stream_dolci_instruct_code(
            quota=q.get("dolci_instruct_code", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_code_py=verifiers["dolci_code"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["dolci_instruct_code"] = st
        print(f"[stream] dolci_instruct_code: {len(t)} tasks", flush=True)

        # 14. AllenAI Dolci-Think-RL-7B (difficulty-calibrated math/quantitative reasoning)
        t, l, st = allenai.stream_dolci_think_math(
            quota=q.get("dolci_think_math", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_math_py=verifiers["dolci_math"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["dolci_think_math"] = st
        print(f"[stream] dolci_think_math: {len(t)} tasks", flush=True)

        # 15. AllenAI IF_multi_constraints_upto5 (2-5 simultaneous programmatic constraints)
        t, l, st = allenai.stream_if_multi_constraints(
            quota=q.get("allenai_if_multi", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_if_py=verifiers["if_constraints"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["allenai_if_multi"] = st
        print(f"[stream] allenai_if_multi: {len(t)} tasks", flush=True)

        # 16. Polyglot JS (Exercism non-heldout ESM/Jest + HumanEval-X JS, Docker gold-verified!)
        t, l, st = v14.stream_polyglot_js(
            quota=q.get("polyglot_js", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_js_mjs=verifiers["polyglot_js"],
            verify_hx_js_mjs=verifiers["humanevalx_js"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["polyglot_js"] = st
        print(f"[stream] polyglot_js: {len(t)} tasks ({st.get('by_subsource', {})})", flush=True)

        # 17. Polyglot C++17 (Exercism non-heldout Catch2 + HumanEval-X C++, Docker gold-verified!)
        t, l, st = v14.stream_polyglot_cpp(
            quota=q.get("polyglot_cpp", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_cpp_sh=verifiers["polyglot_cpp"],
            verify_hx_cpp_sh=verifiers["humanevalx_cpp"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["polyglot_cpp"] = st
        print(f"[stream] polyglot_cpp: {len(t)} tasks ({st.get('by_subsource', {})})", flush=True)

        # 18. Synthetic Long-Context Aggregation / RLM-Required (16k-48k tokens, strict answer.txt, non-OOLONG)
        t, l, st = v14.stream_synth_long_context(
            quota=q.get("synth_long_context", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_lc_py=verifiers["synth_long_context"],
            excl=excl,
            seen=seen,
            rng=rng,
            batch_tag=eff_batch_id,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["synth_long_context"] = st
        print(f"[stream] synth_long_context: {len(t)} tasks ({st.get('by_scenario', {})})", flush=True)

        # 19. Wave 8 (v23) — camel-ai/seta-env-harbor (2026 Harbor Linux/CLI tasks, Docker gold+cold verified!)
        t, l, st = v23.stream_seta_harbor(
            quota=q.get("seta_harbor", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["seta_harbor"] = st
        print(f"[stream] seta_harbor: {len(t)} tasks", flush=True)

        # 20. Wave 8 (v23) — KodCode/KodCode-V1 (hard/medium Python pytest suites, sim<0.60, Docker gold+cold verified!)
        t, l, st = v23.stream_kodcode_v1(
            quota=q.get("kodcode_v1", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
            shard_idx=max(0, next_seq - 8),
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["kodcode_v1"] = st
        print(f"[stream] kodcode_v1: {len(t)} tasks ({st.get('by_subset', {})})", flush=True)

        # 21. Wave 8 (v23) — PrimeIntellect/verifiable-coding-problems (Python + JS + C++17 stdin/stdout, Docker verified!)
        t, l, st = v23.stream_prime_verifiable_code(
            quota=q.get("prime_verifiable_code", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_stdin_py=verifiers["stdin_code"],
            excl=excl,
            seen=seen,
            docker_image=docker_image,
            rng=rng,
            hf_tmp=hf_tmp,
            shard_indices=(max(0, next_seq - 8) % 20, (max(0, next_seq - 8) + 1) % 20),
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["prime_verifiable_code"] = st
        print(f"[stream] prime_verifiable_code: {len(t)} tasks ({st.get('by_lang', {})})", flush=True)

        # 22. Wave 8 (v23) — gretelai/synthetic_text_to_sql (100+ domains, live SQLite DB built & gold SQL verified!)
        t, l, st = v23.stream_gretel_sql_exec(
            quota=q.get("gretel_sql_exec", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_bird_py=verifiers["bird_sql"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["gretel_sql_exec"] = st
        print(f"[stream] gretel_sql_exec: {len(t)} tasks ({st.get('distinct_domains', 0)} domains)", flush=True)

        # 23. Wave 8 (v23) — bevaya/FinQA (SEC filing table + narrative numerical analytics)
        t, l, st = v23.stream_finqa_train(
            quota=q.get("finqa_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_finqa_py=verifiers["finqa"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["finqa_train"] = st
        print(f"[stream] finqa_train: {len(t)} tasks", flush=True)

        # 24. Wave 8 (v23) — next-tat/TAT-QA (hybrid financial table + text arithmetic/count/span)
        t, l, st = v23.stream_tatqa_train(
            quota=q.get("tatqa_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_tatqa_py=verifiers["tatqa"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["tatqa_train"] = st
        print(f"[stream] tatqa_train: {len(t)} tasks ({st.get('by_type', {})})", flush=True)

        # 25. Wave 8 (v23) — theatticusproject/cuad (commercial SEC contract multi-clause audit with verbatim citations)
        t, l, st = v23.stream_cuad_audit(
            quota=q.get("cuad_audit", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_cuad_py=verifiers["cuad_audit"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["cuad_audit"] = st
        print(f"[stream] cuad_audit: {len(t)} tasks", flush=True)

        # 26. Wave 8 (v23) — coastalcph/lex_glue (ecthr_a, unfair_tos, case_hold)
        t, l, st = v23.stream_lexglue_ecthr(
            quota=q.get("lexglue_ecthr", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_multilabel_py=verifiers["multilabel_json"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["lexglue_ecthr"] = st
        print(f"[stream] lexglue_ecthr: {len(t)} tasks", flush=True)

        t, l, st = v23.stream_lexglue_unfair_tos(
            quota=q.get("lexglue_unfair_tos", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_tos_py=verifiers["unfair_tos"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["lexglue_unfair_tos"] = st
        print(f"[stream] lexglue_unfair_tos: {len(t)} tasks", flush=True)

        t, l, st = v23.stream_lexglue_casehold(
            quota=q.get("lexglue_casehold", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_casehold_py=verifiers["casehold"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["lexglue_casehold"] = st
        print(f"[stream] lexglue_casehold: {len(t)} tasks", flush=True)

        # 27. Wave 8 (v23) — jpd459/healthver_resplit & qiaojin/PubMedQA (biomedical/clinical evidence packets)
        t, l, st = v23.stream_healthver_train(
            quota=q.get("healthver_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_claim_py=verifiers["claim_packet"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["healthver_train"] = st
        print(f"[stream] healthver_train: {len(t)} tasks", flush=True)

        t, l, st = v23.stream_pubmedqa_train(
            quota=q.get("pubmedqa_train", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_claim_py=verifiers["claim_packet"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["pubmedqa_train"] = st
        print(f"[stream] pubmedqa_train: {len(t)} tasks", flush=True)

        # 28. Wave 8 (v23) — bdsaglam/musique & hotpotqa/hotpot_qa (multi-hop multi-doc QA + citations)
        t, l, st = v23.stream_musique_multihop(
            quota=q.get("musique_multihop", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_mh_py=verifiers["multihop_citations"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["musique_multihop"] = st
        print(f"[stream] musique_multihop: {len(t)} tasks ({st.get('by_hop', {})})", flush=True)

        t, l, st = v23.stream_hotpotqa_multihop(
            quota=q.get("hotpotqa_multihop", 0),
            ws_root=ws_root,
            oracle_dir=oracle_dir,
            verify_mh_py=verifiers["multihop_citations"],
            excl=excl,
            seen=seen,
            rng=rng,
            hf_tmp=hf_tmp,
            shard_idx=max(0, next_seq - 8),
        )
        all_tasks.extend(t)
        all_ledger.extend(l)
        source_stats["hotpotqa_multihop"] = st
        print(f"[stream] hotpotqa_multihop: {len(t)} tasks ({st.get('by_type', {})})", flush=True)

        # 29. Bonus: Procedural mutated game-arenas across all 20 engine families (saved under by_domain/game-arenas/tasks.json)
        if game_arenas_mutated_count > 0:
            ga_tasks, ga_ledger, ga_st = v23.stream_game_arenas_mutated(
                count=game_arenas_mutated_count,
                out_dir=batch_dir / "by_domain" / "game-arenas",
                seed=seed + next_seq * 9973,
                excl=excl,
                seen=seen,
            )
            all_ledger.extend(ga_ledger)
            source_stats["game_arenas_mutated"] = ga_st
            print(f"[stream] game_arenas_mutated: {len(ga_tasks)} worlds ({ga_st.get('distinct_families', 0)} families)", flush=True)

    # Final hard invariants before writing & advancing ledger!
    seen_in_batch: set[str] = set()
    for task in all_tasks:
        tid = task["id"]
        sg = task["sourceGroup"]
        assert tid not in seen_in_batch, f"Duplicate task ID within batch: {tid}"
        seen_in_batch.add(tid)
        assert isinstance(task.get("verifierCommand"), str) and task["verifierCommand"].strip(), (
            f"verifierCommand must be a shell-quoted string on {tid}"
        )
        assert task.get("split") == "train", f"Batch emitted non-train split on {tid}"
        assert excl.match(tid, sg) is None, f"Contamination leaked into batch: {tid} / {sg}"
        assert excl.match_prompt(str(task.get("prompt") or "")) is None, f"Prompt contamination leaked into batch: {tid}"
        tfam = str(task.get("taskFamily") or "").lower()
        assert "oolong" not in tfam and "ds1000" not in tfam, f"Disallowed benchmark family leaked into batch: {tid} ({tfam})"
        if tfam.startswith("polyglot_js:exercism") or tfam.startswith("polyglot_cpp:exercism"):
            slug = sg.rsplit(":", 1)[-1]
            assert excl.is_aider_polyglot_excluded(slug) is None, f"Aider polyglot slug leaked into batch: {tid} ({slug})"
        if tfam.startswith("bird_sqlite:"):
            db_name = tfam.split(":", 1)[1]
            assert db_name not in excl.bird_dev_dbs, f"BIRD dev DB leaked into batch: {tid} ({db_name})"
            assert "answer.sql" in task["verifierCommand"], f"BIRD train task must use answer.sql: {tid}"

    rng.shuffle(all_tasks)
    tasks_path = batch_dir / "tasks.json"
    _save_json(tasks_path, all_tasks)

    by_domain: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for task in all_tasks:
        by_domain[str(task["domain"])].append(task)
    by_domain_paths: dict[str, str] = {}
    for dom, dtasks in sorted(by_domain.items()):
        dp = batch_dir / "by_domain" / dom / "tasks.json"
        _save_json(dp, dtasks)
        by_domain_paths[dom] = str(dp)

    # Record into persistent single-epoch seen ledger & advance cursor!
    seen.record_batch(all_ledger, eff_batch_id)
    cursor["batch_seq"] = next_seq
    cursor["terminal_lego_offset"] = next_tl_offset
    cursor["total_emitted"] = int(cursor.get("total_emitted", 0)) + len(all_tasks)
    cursor["last_batch_id"] = eff_batch_id
    cursor["updated_at"] = _utc_now()
    cursor.setdefault("batches", []).append(
        {"batch_id": eff_batch_id, "count": len(all_tasks), "tasks_path": str(tasks_path), "ts": _utc_now()}
    )
    _save_json(cursor_path, cursor)

    preflight_report = (
        run_preflight_sample(all_tasks, per_source=preflight_per_family, docker_image=docker_image)
        if preflight_per_family > 0
        else {"checked": 0, "passed": 0, "failed": 0, "results": []}
    )

    batch_bytes = _dir_size_bytes(batch_dir)
    stream_bytes = _dir_size_bytes(stream_root)
    summary = {
        "batch_id": eff_batch_id,
        "created_at": _utc_now(),
        "stream_root": str(stream_root),
        "tasks_path": str(tasks_path),
        "by_domain_paths": by_domain_paths,
        "total_tasks": len(all_tasks),
        "by_domain": {k: len(v) for k, v in sorted(by_domain.items())},
        "by_family_bucket": dict(Counter(str(t["taskFamily"]).split(":")[0] for t in all_tasks).most_common()),
        "by_sandbox": dict(Counter(str(t.get("sandbox") or "git") for t in all_tasks)),
        "source_stats": source_stats,
        "decontamination": {
            "exclusion_ids_loaded": len(excl.ids),
            "exclusion_sources": excl.sources,
            "bird_dev_dbs_blocked": len(excl.bird_dev_dbs),
            "bigcodebench_hard_ids_blocked": len(excl.bcb_hard_ids),
            "aider_polyglot_slugs_blocked": len(excl.aider_polyglot_slugs),
            "aider_polyglot_bare_slugs_blocked": len(excl.aider_polyglot_bare_slugs),
            "oolong_test_windows_blocked": len(excl.oolong_test_windows),
            "leak_count": 0,
        },
        "single_epoch_ledger": {
            "ledger_path": str(ledger_path),
            "cursor_path": str(cursor_path),
            "prior_pool_seeded_count": seeded_prior,
            "total_seen_records": seen.records_count,
            "terminal_lego_next_offset": next_tl_offset,
        },
        "disk_usage": {
            "batch_bytes": batch_bytes,
            "batch_mib": round(batch_bytes / (1024 * 1024), 2),
            "stream_root_bytes": stream_bytes,
            "stream_root_mib": round(stream_bytes / (1024 * 1024), 2),
        },
        "preflight": preflight_report,
    }
    _save_json(batch_dir / "summary.json", summary)
    return summary


def main() -> int:
    ap = argparse.ArgumentParser(description="Continual single-epoch RL-environment-to-NatLang stream adapter.")
    ap.add_argument("--stream-root", default=str(DEFAULT_STREAM_ROOT))
    ap.add_argument("--batch-id", default="", help="Optional explicit batch ID (default: auto batch-XXXX)")
    ap.add_argument("--docker-image", default=DEFAULT_DOCKER_IMAGE)
    ap.add_argument("--seed", type=int, default=20261220)
    ap.add_argument("--no-seed-prior-pools", action="store_true")
    ap.add_argument("--preflight-per-family", type=int, default=1)
    ap.add_argument("--terminal-lego-min-difficulty", choices=["easy", "medium", "hard"], default="medium")
    ap.add_argument("--preset", choices=["default", "v23-large"], default="default", help="Quota preset (default or v23-large ~2,100 tasks)")
    ap.add_argument("--game-arenas-mutated", type=int, default=0, help="Optional bonus mutated game-arenas worlds written to by_domain/game-arenas/tasks.json")
    ap.add_argument("--quota", action="append", default=[], help="Override source quota as source=N (repeatable)")
    args = ap.parse_args()

    quota_overrides: dict[str, int] = dict(V23_LARGE_QUOTAS) if args.preset == "v23-large" else {}
    for item in args.quota:
        if "=" not in item:
            raise SystemExit(f"Invalid --quota {item!r}; expected source=N")
        k, v = item.split("=", 1)
        quota_overrides[k.strip()] = int(v.strip())

    summary = materialize_next_batch(
        stream_root=Path(args.stream_root),
        batch_id=args.batch_id or None,
        quotas=quota_overrides or None,
        docker_image=args.docker_image,
        seed=args.seed,
        seed_prior_pools=not args.no_seed_prior_pools,
        preflight_per_family=args.preflight_per_family,
        terminal_lego_min_difficulty=args.terminal_lego_min_difficulty,
        game_arenas_mutated_count=args.game_arenas_mutated,
    )
    print(
        json.dumps(
            {
                "batch_id": summary["batch_id"],
                "total_tasks": summary["total_tasks"],
                "by_domain": summary["by_domain"],
                "by_family_bucket": summary["by_family_bucket"],
                "by_sandbox": summary["by_sandbox"],
                "disk_usage": summary["disk_usage"],
                "preflight": {k: summary["preflight"][k] for k in ("checked", "passed", "failed")},
            },
            indent=2,
        )
    )
    return 0 if summary["preflight"]["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
