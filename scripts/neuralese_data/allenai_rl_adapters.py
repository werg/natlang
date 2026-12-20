#!/usr/bin/env python3
"""AllenAI OLMo 3 / Dolci / IF_multi_constraints verifiable RL adapters.

Adapts three ungated, offline-verifiable AllenAI RLVR datasets into `DomainTaskSpec` tasks
for `scripts/neuralese_data/stream_rl_environments_to_evolve.py`:
  1. `allenai/Dolci-Instruct-RL` (`code` subset: real Python functions with exact `assert` test suites)
  2. `allenai/Dolci-Think-RL-7B` (`math` subset: difficulty-calibrated `0.1 <= passrate <= 0.75` RLVR tasks)
  3. `allenai/IF_multi_constraints_upto5` (2-5 simultaneous programmatic constraints, 100% deterministic verifier)

Note on `allenai/molmoweb2-rl-tasks`: probed and intentionally excluded from offline sandboxes
because its tasks require live internet web browsing (`start_url: https://espn.com/`, `https://bing.com/`).
"""
from __future__ import annotations

import ast
import hashlib
import json
import os
import random
import re
import shlex
import shutil
import subprocess
import sys
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts"), str(REPO_ROOT / "scripts" / "neuralese_data")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import ingest_broad_domains as broad  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402

SUPPORTED_IF_CONSTRAINTS: frozenset[str] = frozenset({
    "change_case:capital_word_frequency",
    "change_case:english_capital",
    "change_case:english_lowercase",
    "detectable_content:number_placeholders",
    "detectable_content:postscript",
    "detectable_format:json_format",
    "detectable_format:multiple_sections",
    "detectable_format:number_bullet_lists",
    "detectable_format:number_highlighted_sections",
    "detectable_format:square_brackets",
    "detectable_format:title",
    "first_word:first_word_answer",
    "keywords:exclude_word_harder",
    "keywords:existence",
    "keywords:forbidden_words",
    "keywords:frequency",
    "keywords:letter_frequency",
    "keywords:palindrome",
    "keywords:start_end",
    "keywords:word_once",
    "last_word:last_word_answer",
    "length_constraints:nth_paragraph_first_word",
    "length_constraints:number_paragraphs",
    "length_constraints:number_sentences",
    "length_constraints:number_words",
    "letters:letter_counting2",
    "punctuation:no_comma",
    "punctuation:punctuation_dot",
    "punctuation:punctuation_exclamation",
    "startend:end_checker",
    "startend:quotation",
})


def _download_file(url: str, dst: Path, timeout_s: float = 120.0) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "natlang-evolve-stream/1.0"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp, dst.open("wb") as out:
        shutil.copyfileobj(resp, out)
    return dst


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# --------------------------------------------------------------------------- External Verifiers


VERIFY_DOLCI_CODE_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for AllenAI Dolci-Instruct-RL Python code assertion suites."""
import json
import os
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
solution_path = Path(sys.argv[2]).resolve()
timeout_s = float(sys.argv[3]) if len(sys.argv) > 3 else 20.0

if not solution_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {solution_path.name}"}))
    sys.exit(1)

sol_code = solution_path.read_text(encoding="utf-8").strip()
if not sol_code:
    print(json.dumps({"passed": False, "error": "empty solution.py"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
asserts = list(oracle["asserts"])

runner = textwrap.dedent("""
import json, sys, traceback
from pathlib import Path

sol_code = Path(sys.argv[1]).read_text(encoding="utf-8")
asserts = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))

ns = {"__name__": "__main__"}
try:
    exec(compile(sol_code, "solution.py", "exec"), ns)
except Exception as exc:
    print(json.dumps({"passed": False, "stage": "exec_solution", "error": f"{type(exc).__name__}: {exc}"}))
    sys.exit(1)

passed_cnt = 0
for idx, stmt in enumerate(asserts):
    try:
        exec(compile(stmt, f"assert_{idx}.py", "exec"), ns)
        passed_cnt += 1
    except Exception as exc:
        print(json.dumps({
            "passed": False,
            "stage": "assert",
            "passed_asserts": passed_cnt,
            "total_asserts": len(asserts),
            "failed_index": idx,
            "error": f"{type(exc).__name__}: {exc}",
        }))
        sys.exit(1)

print(json.dumps({"passed": True, "passed_asserts": passed_cnt, "total_asserts": len(asserts)}))
sys.exit(0)
""").strip() + "\n"

with tempfile.TemporaryDirectory(prefix="dolci_code_") as td:
    td_p = Path(td)
    (td_p / "sol.py").write_text(sol_code, encoding="utf-8")
    (td_p / "asserts.json").write_text(json.dumps(asserts), encoding="utf-8")
    (td_p / "runner.py").write_text(runner, encoding="utf-8")
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", MPLBACKEND="Agg")
    try:
        proc = subprocess.run(
            [sys.executable, str(td_p / "runner.py"), str(td_p / "sol.py"), str(td_p / "asserts.json")],
            cwd=str(td_p),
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
        print(json.dumps({"passed": False, "error": (proc.stderr or "verifier crashed")[-300:]}))
    sys.exit(0 if proc.returncode == 0 else 1)
'''

VERIFY_DOLCI_MATH_SCRIPT = r'''#!/usr/bin/env python3
"""External oracle verifier for AllenAI Dolci-Think-RL math/reasoning tasks."""
import json
import math
import re
import sys
from fractions import Fraction
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
ans_path = Path(sys.argv[2]).resolve()

if not ans_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {ans_path.name}"}))
    sys.exit(1)

raw_pred = ans_path.read_text(encoding="utf-8").strip()
if not raw_pred:
    print(json.dumps({"passed": False, "error": "empty answer.txt"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
golds = [str(g).strip() for g in oracle["ground_truth"] if str(g).strip()]

def clean_math(s: str) -> str:
    s = str(s or "").strip()
    if s.startswith("```"):
        s = "\n".join(ln for ln in s.splitlines() if not ln.strip().startswith("```")).strip()
    # Extract \boxed{...} if present
    m = re.search(r"\\boxed\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}", s)
    if m:
        s = m.group(1).strip()
    lines = [ln.strip() for ln in s.splitlines() if ln.strip()]
    if lines:
        s = lines[-1]
    s = re.sub(r"^(?:final\s+answer|answer)\s*[:=]\s*", "", s, flags=re.I).strip()
    s = s.strip("$` ")
    s = s.replace("\\,", "").replace("\\!", "").replace("\\left", "").replace("\\right", "")
    s = re.sub(r"\\dfrac\b|\\tfrac\b", r"\\frac", s)
    s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", s)
    s = s.replace(" ", "").rstrip(".")
    return s

def to_float(expr: str):
    c = expr.replace(",", "")
    if re.fullmatch(r"-?\d+(?:\.\d+)?", c):
        return float(c)
    if re.fullmatch(r"\(?-?\d+\)?/\(?-?\d+\)?", c):
        try:
            a, b = c.replace("(", "").replace(")", "").split("/")
            return float(Fraction(int(a), int(b)))
        except Exception:
            return None
    try:
        import sympy as sp
        val = sp.sympify(c.replace("^", "**"))
        if val.is_number:
            return float(val.evalf())
    except Exception:
        pass
    return None

def sym_equal(a: str, b: str) -> bool:
    if a.lower() == b.lower():
        return True
    fa, fb = to_float(a), to_float(b)
    if fa is not None and fb is not None and math.isfinite(fa) and math.isfinite(fb):
        if math.isclose(fa, fb, rel_tol=1e-6, abs_tol=1e-6):
            return True
    try:
        import sympy as sp
        sa = sp.sympify(a.replace("^", "**"))
        sb = sp.sympify(b.replace("^", "**"))
        if sp.simplify(sa - sb) == 0:
            return True
    except Exception:
        pass
    return False

pred_c = clean_math(raw_pred)
passed = any(sym_equal(pred_c, clean_math(g)) for g in golds)
print(json.dumps({"passed": passed, "pred": pred_c[:80]}))
sys.exit(0 if passed else 1)
'''

VERIFY_IF_CONSTRAINTS_SCRIPT = r'''#!/usr/bin/env python3
"""Deterministic multi-constraint verifier for AllenAI IF_multi_constraints_upto5."""
import json
import re
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
resp_path = Path(sys.argv[2]).resolve()

if not resp_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {resp_path.name}"}))
    sys.exit(1)

text = resp_path.read_text(encoding="utf-8")
if not text.strip():
    print(json.dumps({"passed": False, "error": "empty response.txt"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
constraints = oracle["constraints"]

def words(s: str) -> list[str]:
    return re.findall(r"[A-Za-z0-9']+", s)

def sentences(s: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", s.strip()) if p.strip()]
    return parts

def check_rel(actual: int, target: int, relation: str) -> bool:
    rel = str(relation or "at least").strip().lower()
    if rel in ("less than", "fewer than", "<"):
        return actual < target
    if rel in ("at most", "less than or equal to", "<="):
        return actual <= target
    if rel in ("equal to", "exactly", "="):
        return actual == target
    return actual >= target

def check_one(cid: str, kw: dict, s: str) -> tuple[bool, str]:
    kw = kw or {}
    ws = words(s)
    low = s.lower()

    if cid == "detectable_format:json_format":
        cand = s.strip()
        if cand.startswith("```"):
            lines = [ln for ln in cand.splitlines() if not ln.strip().startswith("```")]
            cand = "\n".join(lines).strip()
        try:
            json.loads(cand)
            return True, "ok"
        except Exception as exc:
            return False, f"invalid json: {exc}"

    if cid == "detectable_format:title":
        ok = bool(re.search(r"<<[^<>\n]+>>", s))
        return ok, "title <<...>>"

    if cid == "detectable_format:number_bullet_lists":
        n = int(kw.get("num_bullets", 1))
        cnt = len(re.findall(r"(?m)^\s*(?:\*|-|\u2022)\s+\S", s))
        return cnt == n, f"bullets={cnt} expected={n}"

    if cid == "detectable_format:number_highlighted_sections":
        n = int(kw.get("num_highlights", 1))
        cnt = len(re.findall(r"\*[^*\n]+\*", s))
        return cnt >= n, f"highlights={cnt} expected>={n}"

    if cid == "detectable_format:multiple_sections":
        spl = str(kw.get("section_spliter") or kw.get("section_splitter") or "Section")
        n = int(kw.get("num_sections", 1))
        cnt = len(re.findall(rf"\b{re.escape(spl)}\s+\d+", s, flags=re.I))
        return cnt >= n, f"sections={cnt} expected>={n}"

    if cid == "detectable_format:square_brackets":
        toks = [t for t in re.split(r"\s+", s.strip()) if t]
        ok = bool(toks) and all(t.startswith("[") and t.endswith("]") and len(t) >= 3 for t in toks)
        return ok, "all tokens bracketed"

    if cid == "detectable_content:number_placeholders":
        n = int(kw.get("num_placeholders", 1))
        cnt = len(re.findall(r"\[[^\[\]\n]+\]", s))
        return cnt >= n, f"placeholders={cnt} expected>={n}"

    if cid == "detectable_content:postscript":
        marker = str(kw.get("postscript_marker") or "P.S.").strip()
        ok = marker.lower() in low
        return ok, f"postscript {marker!r}"

    if cid == "length_constraints:number_words":
        n = int(kw.get("num_words", 1))
        rel = str(kw.get("relation") or "at least")
        return check_rel(len(ws), n, rel), f"words={len(ws)} {rel} {n}"

    if cid == "length_constraints:number_sentences":
        n = int(kw.get("num_sentences", 1))
        rel = str(kw.get("relation") or "at least")
        sc = len(sentences(s))
        return check_rel(sc, n, rel), f"sentences={sc} {rel} {n}"

    if cid == "length_constraints:number_paragraphs":
        n = int(kw.get("num_paragraphs", 1))
        if "***" in s:
            paras = [p.strip() for p in s.split("***") if p.strip()]
        else:
            paras = [p.strip() for p in re.split(r"\n\s*\n", s.strip()) if p.strip()]
        return len(paras) == n, f"paragraphs={len(paras)} expected={n}"

    if cid == "length_constraints:nth_paragraph_first_word":
        n = int(kw.get("num_paragraphs", 1))
        nth = int(kw.get("nth_paragraph", 1))
        fw = str(kw.get("first_word") or "").strip().lower()
        paras = [p.strip() for p in re.split(r"\n\s*\n", s.strip()) if p.strip()]
        if len(paras) != n or nth < 1 or nth > len(paras):
            return False, f"paragraphs={len(paras)} expected={n}"
        pws = words(paras[nth - 1])
        ok = bool(pws) and pws[0].lower() == fw
        return ok, f"para[{nth}] first_word={pws[0] if pws else None!r} expected={fw!r}"

    if cid == "keywords:existence":
        req = [str(k).lower() for k in (kw.get("keywords") or []) if str(k).strip()]
        missing = [k for k in req if not re.search(rf"\b{re.escape(k)}\b", low)]
        return len(missing) == 0, f"missing_keywords={missing}"

    if cid == "keywords:forbidden_words":
        forb = [str(k).lower() for k in (kw.get("forbidden_words") or []) if str(k).strip()]
        found = [k for k in forb if re.search(rf"\b{re.escape(k)}\b", low)]
        return len(found) == 0, f"forbidden_found={found}"

    if cid == "keywords:exclude_word_harder":
        k = str(kw.get("keyword") or "").lower().strip()
        ok = bool(k) and (k not in low)
        return ok, f"excluded={k!r}"

    if cid == "keywords:frequency":
        k = str(kw.get("keyword") or "").lower().strip()
        n = int(kw.get("frequency", 1))
        rel = str(kw.get("relation") or "at least")
        cnt = len(re.findall(rf"\b{re.escape(k)}\b", low)) if k else 0
        return check_rel(cnt, n, rel), f"kw({k})={cnt} {rel} {n}"

    if cid in ("keywords:letter_frequency", "letters:letter_counting2"):
        ch = str(kw.get("letter") or "").lower()[:1]
        n = int(kw.get("let_frequency", 1))
        rel = str(kw.get("let_relation") or "at least")
        cnt = low.count(ch) if ch else 0
        return check_rel(cnt, n, rel), f"letter({ch})={cnt} {rel} {n}"

    if cid == "keywords:word_once":
        k = str(kw.get("keyword") or "").lower().strip()
        cnt = len(re.findall(rf"\b{re.escape(k)}\b", low)) if k else 0
        return cnt == 1, f"word_once({k})={cnt}"

    if cid == "keywords:start_end":
        ok = len(ws) >= 2 and ws[0].lower() == ws[-1].lower()
        return ok, f"start={ws[0] if ws else None!r} end={ws[-1] if ws else None!r}"

    if cid == "keywords:palindrome":
        pals = [w for w in ws if len(w) >= 5 and w.lower() == w.lower()[::-1]]
        return len(pals) > 0, f"palindromes={pals[:3]}"

    if cid == "change_case:english_lowercase":
        return s == s.lower() and any(c.isalpha() for c in s), "all_lowercase"

    if cid == "change_case:english_capital":
        return s == s.upper() and any(c.isalpha() for c in s), "all_uppercase"

    if cid == "change_case:capital_word_frequency":
        n = int(kw.get("capital_frequency", 1))
        rel = str(kw.get("capital_relation") or "at least")
        cnt = sum(1 for w in ws if w.isupper() and any(c.isalpha() for c in w))
        return check_rel(cnt, n, rel), f"allcaps_words={cnt} {rel} {n}"

    if cid == "punctuation:no_comma":
        return "," not in s, "no_comma"

    if cid == "punctuation:punctuation_dot":
        return "." not in s, "no_dot"

    if cid == "punctuation:punctuation_exclamation":
        return "!" not in s, "no_exclamation"

    if cid == "startend:end_checker":
        ep = str(kw.get("end_phrase") or "").strip().lower()
        ok = s.strip().lower().endswith(ep)
        return ok, f"ends_with {ep!r}"

    if cid == "startend:quotation":
        st = s.strip()
        return len(st) >= 2 and st.startswith('"') and st.endswith('"'), "wrapped_in_quotes"

    if cid == "first_word:first_word_answer":
        fw = str(kw.get("first_word") or "").strip().lower()
        ok = bool(ws) and ws[0].lower() == fw
        return ok, f"first_word={ws[0] if ws else None!r} expected={fw!r}"

    if cid == "last_word:last_word_answer":
        lw = str(kw.get("last_word") or "").strip().lower()
        ok = bool(ws) and ws[-1].lower() == lw
        return ok, f"last_word={ws[-1] if ws else None!r} expected={lw!r}"

    return False, f"unsupported_constraint:{cid}"

results = []
failed = []
for item in constraints:
    ok, msg = check_one(item["id"], item.get("kwargs") or {}, text)
    results.append({"id": item["id"], "passed": ok, "detail": msg})
    if not ok:
        failed.append(f"{item['id']}: {msg}")

passed = len(constraints) > 0 and len(failed) == 0
print(json.dumps({"passed": passed, "total": len(constraints), "passed_count": len(constraints) - len(failed), "failed": failed[:6]}))
sys.exit(0 if passed else 1)
'''


def write_allenai_verifiers(verifiers_dir: Path) -> dict[str, Path]:
    verifiers_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, Path] = {}
    for key, (fname, body) in {
        "dolci_code": ("verify_dolci_code.py", VERIFY_DOLCI_CODE_SCRIPT),
        "dolci_math": ("verify_dolci_math.py", VERIFY_DOLCI_MATH_SCRIPT),
        "if_constraints": ("verify_if_constraints.py", VERIFY_IF_CONSTRAINTS_SCRIPT),
    }.items():
        p = verifiers_dir / fname
        p.write_text(body.lstrip(), encoding="utf-8")
        p.chmod(0o755)
        out[key] = p
    return out


def _normalize_decontam_id(raw: str) -> list[str]:
    """Produce normalized candidate ID forms for benchmark decontamination."""
    s = str(raw or "").strip()
    if not s:
        return []
    out = [s]
    low = s.lower()
    if low != s:
        out.append(low)
    # Strip common dataset prefixes (e.g. `code_bigcodebench_123`, `humaneval_42`, `math:123`)
    for sep in (":", "/", "::"):
        if sep in s:
            tail = s.rsplit(sep, 1)[-1].strip()
            if tail:
                out.append(tail)
                if tail.lower() != tail:
                    out.append(tail.lower())
    m_bcb = re.search(r"bigcodebench[\s/_:-]*(\d+)", s, flags=re.I)
    if m_bcb:
        out.extend([f"BigCodeBench/{m_bcb.group(1)}", m_bcb.group(1)])
    return list(dict.fromkeys(out))


def _extract_benchmark_id_refs(text: str) -> list[str]:
    """Extract explicit benchmark identifiers embedded in prompt or source metadata."""
    refs: list[str] = []
    for m in re.finditer(r"\bBigCodeBench[/:\s_-]+(\d+)\b", text, flags=re.I):
        refs.append(f"BigCodeBench/{m.group(1)}")
        refs.append(m.group(1))
    return list(dict.fromkeys(refs))


def decontaminate_allenai_item(
    excl: Any,
    *,
    prompt: str,
    raw_ids: list[str] | tuple[str, ...] = (),
    extra_texts: list[str] | tuple[str, ...] = (),
) -> str | None:
    """Fail-closed benchmark decontamination across normalized IDs, prompt hashes, n-grams, and reservation patterns.

    Returns the matched exclusion key/reason if contaminated, or ``None`` if clean.
    """
    if excl is None or not hasattr(excl, "match"):
        raise ValueError("ExclusionIndex is required for fail-closed AllenAI decontamination")

    candidate_keys: list[str] = []
    for rid in raw_ids:
        candidate_keys.extend(_normalize_decontam_id(rid))
    for txt in (prompt, *extra_texts):
        if txt:
            candidate_keys.extend(_extract_benchmark_id_refs(txt))
            # Exact natlang.source-split-reservations/1 SHA-256 of normalized model-visible text
            candidate_keys.append(evolve_ingest.source_split_text_hash(txt))

    hit = excl.match(*candidate_keys)
    if hit is not None:
        return f"id:{hit}"

    if hasattr(excl, "match_normalized_id"):
        nhit = excl.match_normalized_id(*candidate_keys)
        if nhit is not None:
            return f"norm_id:{nhit}"

    if hasattr(excl, "match_prompt"):
        for txt in (prompt, *extra_texts):
            if txt:
                phit = excl.match_prompt(txt)
                if phit is not None:
                    return f"prompt:{phit}"

    return None


# --------------------------------------------------------------------------- Adapter A: allenai/Dolci-Instruct-RL (Code)


def stream_dolci_instruct_code(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_code_py: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/allenai/Dolci-Instruct-RL/resolve/main/data/train-00000-of-00003.parquet",
        hf_tmp / "dolci_instruct_0.parquet",
    )
    table = pq.read_table(pq_path, columns=["prompt", "ground_truth", "dataset", "dataset_source"])
    indices = list(range(table.num_rows))
    rng.shuffle(indices)

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()

    for i in indices:
        if len(tasks) >= quota:
            break
        ds_val = table["dataset"][i].as_py()
        ds_list = ds_val if isinstance(ds_val, list) else [ds_val]
        if "code" not in [str(x).lower() for x in ds_list if x]:
            continue
        prompt_raw = str(table["prompt"][i].as_py() or "").strip()
        if prompt_raw.startswith("user:"):
            prompt_raw = prompt_raw[5:].strip()
        if len(prompt_raw) < 60 or len(prompt_raw) > 8000:
            skipped["prompt_length"] += 1
            continue
        gt_val = table["ground_truth"][i].as_py()
        gt_list = gt_val if isinstance(gt_val, list) else [gt_val]
        asserts: list[str] = []
        for g in gt_list:
            if not isinstance(g, str):
                continue
            try:
                parsed = json.loads(g)
                if isinstance(parsed, list):
                    asserts.extend(str(a) for a in parsed if isinstance(a, str) and a.strip())
            except Exception:
                pass
        if len(asserts) < 3 or len(asserts) > 40:
            skipped["assert_count"] += 1
            continue
        # Validate every assert parses cleanly as Python and does not require live network.
        joined_asserts = "\n".join(asserts)
        try:
            ast.parse(joined_asserts)
        except SyntaxError:
            skipped["invalid_assert_syntax"] += 1
            continue
        if evolve_ingest.detect_offline_network_requirement(prompt_raw, joined_asserts):
            skipped["live_network"] += 1
            continue

        ds_src = str(table["dataset_source"][i].as_py() or "").strip()
        h = hashlib.sha1(prompt_raw.encode()).hexdigest()[:10]
        tid = f"se_dolci_code_{h}"
        sg = f"dolci-instruct-code:{h}"
        if decontaminate_allenai_item(
            excl,
            prompt=prompt_raw,
            raw_ids=[tid, sg, f"dolci_code:{h}", ds_src],
            extra_texts=[joined_asserts],
        ):
            skipped["excluded"] += 1
            continue
        if seen.is_seen(tid, sg, f"dolci_code:{h}"):
            skipped["seen"] += 1
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "prompt.md").write_text(
            f"# Dolci-Instruct-RL Python Code Task ({tid})\n\n"
            f"{prompt_raw}\n\n"
            "## Output Contract\n\n"
            "Write a clean, self-contained Python implementation in `/app/solution.py` matching the exact function "
            "name(s), argument types, edge cases, and exceptions described above. Verify thoroughly with Python.\n",
            encoding="utf-8",
        )
        (ws / "solution.py").write_text("# Implement your solution here\nraise NotImplementedError('stub')\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init dolci code {tid}")

        ver_dir = oracle_dir / tid
        if ver_dir.exists():
            shutil.rmtree(ver_dir)
        ver_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(verify_code_py, ver_dir / "verify_dolci_code.py")
        _save_json(ver_dir / "oracle.json", {"id": tid, "asserts": asserts})

        tasks.append(
            {
                "id": tid,
                "domain": "software-engineering",
                "taskFamily": "dolci_rl:python_code",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "medium",
                "sandbox": "docker",
                "dockerImage": docker_image,
                "containerWorkdir": "/app",
                "sourceDir": str(ws),
                "verifierDir": str(ver_dir),
                "verifierCommand": shlex.join(["python3", "/verifier/verify_dolci_code.py", "/verifier/oracle.json", "/app/solution.py"]),
                "prompt": (
                    f"AllenAI Dolci-Instruct-RL coding task ({tid}): Read `/app/prompt.md`, implement the exact "
                    "requested Python function(s) and edge-case checks in `/app/solution.py`, and test with Python."
                ),
                "tags": ["dolci-rl", "allenai", "python", "coding", "rlvr"],
                "packages": ["lang-python"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": f"dolci_code:{h}", "source": "dolci_instruct_code"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- Adapter B: allenai/Dolci-Think-RL-7B (Math)


def stream_dolci_think_math(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_math_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/allenai/Dolci-Think-RL-7B/resolve/main/data/train-00000-of-00009.parquet",
        hf_tmp / "dolci_think_0.parquet",
    )
    table = pq.read_table(pq_path, columns=["prompt", "ground_truth", "dataset", "custom_id", "passrate"])
    indices = list(range(table.num_rows))
    rng.shuffle(indices)

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()

    for i in indices:
        if len(tasks) >= quota:
            break
        ds_val = table["dataset"][i].as_py()
        ds_list = ds_val if isinstance(ds_val, list) else [ds_val]
        if "math" not in [str(x).lower() for x in ds_list if x]:
            continue
        pr = table["passrate"][i].as_py()
        if pr is not None and not (0.10 <= float(pr) <= 0.75):
            skipped["passrate_out_of_band"] += 1
            continue
        prompt_raw = str(table["prompt"][i].as_py() or "").strip()
        if prompt_raw.startswith("user:"):
            prompt_raw = prompt_raw[5:].strip()
        if len(prompt_raw) < 40 or len(prompt_raw) > 5000:
            skipped["prompt_length"] += 1
            continue
        gt_val = table["ground_truth"][i].as_py()
        golds = [str(x).strip() for x in (gt_val if isinstance(gt_val, list) else [gt_val]) if str(x or "").strip()]
        if not golds or len(golds[0]) > 80:
            skipped["bad_ground_truth"] += 1
            continue

        cid = str(table["custom_id"][i].as_py() or "").strip()
        h = hashlib.sha1((cid or prompt_raw).encode()).hexdigest()[:10]
        tid = f"da_dolci_math_{h}"
        sg = f"dolci-think-math:{cid or h}"
        if decontaminate_allenai_item(
            excl,
            prompt=prompt_raw,
            raw_ids=[tid, sg, cid],
        ):
            skipped["excluded"] += 1
            continue
        if seen.is_seen(tid, sg, cid or h):
            skipped["seen"] += 1
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "problem.md").write_text(
            f"# Quantitative / Algorithmic Reasoning Task ({tid})\n\n"
            f"{prompt_raw}\n\n"
            "## Output Contract\n\n"
            "Use Python/SymPy or exact analytical derivation to verify your answer, then write ONLY the final "
            "simplified answer (number, fraction, or exact expression) to `answer.txt`.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init dolci math {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": tid, "custom_id": cid, "passrate": pr, "ground_truth": golds})
        tasks.append(
            {
                "id": tid,
                "domain": "data-analytics",
                "taskFamily": "dolci_rl:quantitative_reasoning",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_math_py), str(oracle_file), "answer.txt"]),
                "prompt": (
                    f"AllenAI Dolci-Think-RL quantitative reasoning task ({tid}): Read `problem.md`, write a quick "
                    "verification script in Python to double-check your derivation/edge cases, and write the exact "
                    "final answer to `answer.txt`."
                ),
                "tags": ["dolci-rl", "allenai", "math", "reasoning", "rlvr"],
                "packages": ["data-spreadsheet-finance"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": cid or h, "source": "dolci_think_math"})

    return tasks, ledger_entries, {"available": True, "emitted": len(tasks), "skipped": dict(skipped)}


# --------------------------------------------------------------------------- Adapter C: allenai/IF_multi_constraints_upto5


def stream_if_multi_constraints(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_if_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    hf_tmp: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}
    import pyarrow.parquet as pq

    pq_path = _download_file(
        "https://huggingface.co/datasets/allenai/IF_multi_constraints_upto5/resolve/main/data/train-00000-of-00001.parquet",
        hf_tmp / "if_multi_constraints.parquet",
    )
    table = pq.read_table(pq_path, columns=["key", "messages", "ground_truth", "constraint_type"])
    indices = list(range(table.num_rows))
    rng.shuffle(indices)

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()
    constraint_hist = Counter()

    for i in indices:
        if len(tasks) >= quota:
            break
        key = str(table["key"][i].as_py() or "").strip()
        if "wildguard" in key.lower():
            skipped["safety_filtered"] += 1
            continue
        msgs = table["messages"][i].as_py()
        if not isinstance(msgs, list) or not msgs:
            continue
        user_msg = str(msgs[0].get("content") or "").strip() if isinstance(msgs[0], dict) else ""
        if len(user_msg) < 60 or len(user_msg) > 5000:
            skipped["prompt_length"] += 1
            continue
        # Keep predominantly ASCII/English prompts for clean deterministic token/word checking.
        ascii_ratio = sum(1 for c in user_msg if ord(c) < 128) / max(1, len(user_msg))
        if ascii_ratio < 0.94:
            skipped["non_english"] += 1
            continue

        gt_raw = table["ground_truth"][i].as_py()
        if isinstance(gt_raw, str):
            try:
                gt_parsed = ast.literal_eval(gt_raw)
            except Exception:
                skipped["bad_gt"] += 1
                continue
        else:
            gt_parsed = gt_raw
        if not isinstance(gt_parsed, list) or not gt_parsed:
            skipped["bad_gt"] += 1
            continue

        constraints: list[dict[str, Any]] = []
        all_supported = True
        for entry in gt_parsed:
            if not isinstance(entry, dict):
                all_supported = False
                break
            cids = entry.get("instruction_id") or []
            kws = entry.get("kwargs") or [None] * len(cids)
            if len(cids) != len(kws):
                all_supported = False
                break
            for cid, kw in zip(cids, kws):
                scid = str(cid)
                if scid not in SUPPORTED_IF_CONSTRAINTS:
                    all_supported = False
                    break
                constraints.append({"id": scid, "kwargs": kw if isinstance(kw, dict) else {}})
            if not all_supported:
                break

        if not all_supported or len(constraints) < 2:
            skipped["unsupported_or_single_constraint"] += 1
            continue

        h = hashlib.sha1((key + ":" + user_msg[:120]).encode()).hexdigest()[:10]
        tid = f"ko_ifmulti_{h}"
        sg = f"allenai-if-multi:{key or h}"
        if decontaminate_allenai_item(
            excl,
            prompt=user_msg,
            raw_ids=[tid, sg, key],
        ):
            skipped["excluded"] += 1
            continue
        if seen.is_seen(tid, sg, key or h):
            skipped["seen"] += 1
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "BRIEF.md").write_text(
            f"# Multi-Constraint Compliance Task ({tid}, {len(constraints)} constraints)\n\n"
            f"{user_msg}\n\n"
            "## Output Contract\n\n"
            "Write your complete final response satisfying EVERY formatting, structural, lexical, and length "
            "constraint above into `response.txt`. Programmatically verify every constraint (word/paragraph/bullet "
            "counts, required/forbidden keywords, casing, punctuation, markers) before finishing.\n",
            encoding="utf-8",
        )
        broad._git_init_workspace(ws, f"init if multi constraints {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(oracle_file, {"id": tid, "key": key, "constraints": constraints})
        for c in constraints:
            constraint_hist[c["id"]] += 1
        tasks.append(
            {
                "id": tid,
                "domain": "knowledge-operations",
                "taskFamily": "allenai_if:multi_constraints",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "hard" if len(constraints) >= 3 else "medium",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_if_py), str(oracle_file), "response.txt"]),
                "prompt": (
                    f"Multi-constraint compliance task ({tid}, {len(constraints)} simultaneous constraints): "
                    "Read `BRIEF.md`, draft the requested response, programmatically check EVERY constraint in Python "
                    "(counts, markers, forbidden/required words, casing, punctuation), and write the verified final text "
                    "to `response.txt`."
                ),
                "tags": ["knowledge-operations", "policy-compliance", "instruction-following", "allenai-if", "rlvr"],
                "packages": ["ops-policy-compliance"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": key or h, "source": "allenai_if_multi"})

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "top_constraints": dict(constraint_hist.most_common(12)),
        "skipped": dict(skipped),
    }
