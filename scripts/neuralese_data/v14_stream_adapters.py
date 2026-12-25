#!/usr/bin/env python3
"""Wave 7 (v14) streaming RL adapters for polyglot JS/C++ SWE and synthetic long-context aggregation.

Provides two strictly decontaminated, live-verified RL task families for
`scripts/neuralese_data/stream_rl_environments_to_evolve.py`:
  1. Polyglot JS/TS (Node 20 ESM / Jest-style) and C++17 (`g++ -std=c++17`) SWE tasks:
     - Non-heldout Exercism JavaScript & C++ practice exercises (excluding ALL 225
       `aider_polyglot` slugs and ALL 100 distinct bare exercise names across all 6
       languages, plus prompt n-gram/hash decontamination), live-verified inside
       `natlang-swe-py312:v4` (cold starter FAIL + official reference solution PASS).
     - `THUDM/humaneval-x` JS & C++ algorithmic tasks (strictly decontaminated and
       live-verified inside `natlang-swe-py312:v4`: cold stub FAIL + canonical PASS).
  2. Synthetic Long-Context Aggregation / RLM-Required tasks (16k-48k tokens, strictly
     non-OOLONG):
     - Deterministically generated multi-record structured corpora (`service_telemetry`,
       `support_tickets`, `transaction_ledger`, `deployment_audit`) spanning 16k-48k tokens
       in `context.txt`, paired with deterministic exact ground-truth aggregations
       (`filtered_count`, `filtered_sum`, `group_argmax`, `group_argmin`, `month_peak`,
       `needle_correlate`) and a strict single-line exact-match `answer.txt` verifier.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import random
import re
import shlex
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "scripts"), str(REPO_ROOT / "scripts" / "neuralese_data")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import ingest_broad_domains as broad  # noqa: E402
import ingest_evolve_tasks as evolve_ingest  # noqa: E402


def _download_file(url: str, dst: Path, timeout_s: float = 90.0) -> Path:
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "natlang-evolve-stream/1.0"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp, dst.open("wb") as out:
        shutil.copyfileobj(resp, out)
    return dst


def _save_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _safe_rel_path(raw_rel: str) -> Path | None:
    rel = Path(str(raw_rel).lstrip("/"))
    if not rel.parts or any(part in ("..", ".", "") for part in rel.parts):
        return None
    return rel


# --------------------------------------------------------------------------- External Verifiers


VERIFY_POLYGLOT_JS_SCRIPT = r'''#!/usr/bin/env node
/**
 * Zero-dependency offline Node ESM Jest-compatible test runner for polyglot JS exercises.
 * Runs all tests (including Exercism `xtest`/`xit` cases) against the agent workspace `/app`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const verifierDir = path.resolve(process.argv[2] || '/verifier');
const workDir = process.cwd();

const specFiles = fs
  .readdirSync(verifierDir)
  .filter((f) => /\.(?:spec|test)\.js$/i.test(f))
  .sort();

if (!specFiles.length) {
  console.error(JSON.stringify({ passed: false, error: 'no JS spec files in verifier dir' }));
  process.exit(1);
}

function deepMatches(actual, expected) {
  if (expected && typeof expected === 'object' && expected.__jestAsymmetric) {
    return expected.matches(actual);
  }
  if (Object.is(actual, expected)) return true;
  if (actual === null || expected === null || typeof actual !== 'object' || typeof expected !== 'object') {
    return false;
  }
  if (Array.isArray(actual) !== Array.isArray(expected)) return false;
  if (Array.isArray(actual)) {
    if (actual.length !== expected.length) return false;
    return actual.every((v, i) => deepMatches(v, expected[i]));
  }
  if (actual instanceof Date && expected instanceof Date) return actual.getTime() === expected.getTime();
  if (actual instanceof RegExp && expected instanceof RegExp) return actual.toString() === expected.toString();
  if (actual instanceof Set && expected instanceof Set) {
    if (actual.size !== expected.size) return false;
    for (const v of actual) if (!expected.has(v)) return false;
    return true;
  }
  if (actual instanceof Map && expected instanceof Map) {
    if (actual.size !== expected.size) return false;
    for (const [k, v] of actual.entries()) {
      if (!expected.has(k) || !deepMatches(v, expected.get(k))) return false;
    }
    return true;
  }
  const ak = Object.keys(actual).filter((k) => actual[k] !== undefined);
  const ek = Object.keys(expected).filter((k) => expected[k] !== undefined);
  if (ak.length !== ek.length) return false;
  return ek.every((k) => Object.prototype.hasOwnProperty.call(actual, k) && deepMatches(actual[k], expected[k]));
}

function makeExpect(actual, negated = false) {
  const check = (cond, msg) => {
    const ok = negated ? !cond : cond;
    if (!ok) throw new Error(negated ? `Expected NOT: ${msg}` : msg);
  };
  const api = {
    get not() {
      return makeExpect(actual, !negated);
    },
    toBe(exp) {
      check(Object.is(actual, exp), `Expected ${JSON.stringify(actual)} to be ${JSON.stringify(exp)}`);
    },
    toEqual(exp) {
      check(deepMatches(actual, exp), `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(exp)}`);
    },
    toStrictEqual(exp) {
      let ok = true;
      try {
        assert.deepStrictEqual(actual, exp);
      } catch {
        ok = false;
      }
      check(ok, `Expected ${JSON.stringify(actual)} to strictly equal ${JSON.stringify(exp)}`);
    },
    toBeCloseTo(exp, precision = 2) {
      const diff = Math.abs(Number(actual) - Number(exp));
      const tol = Math.pow(10, -precision) / 2;
      check(diff < tol, `Expected ${actual} to be close to ${exp} (precision ${precision})`);
    },
    toBeTruthy() {
      check(Boolean(actual), `Expected ${JSON.stringify(actual)} to be truthy`);
    },
    toBeFalsy() {
      check(!actual, `Expected ${JSON.stringify(actual)} to be falsy`);
    },
    toBeNull() {
      check(actual === null, `Expected ${JSON.stringify(actual)} to be null`);
    },
    toBeUndefined() {
      check(actual === undefined, `Expected ${JSON.stringify(actual)} to be undefined`);
    },
    toBeDefined() {
      check(actual !== undefined, `Expected value to be defined`);
    },
    toBeNaN() {
      check(Number.isNaN(actual), `Expected ${actual} to be NaN`);
    },
    toBeGreaterThan(exp) {
      check(actual > exp, `Expected ${actual} > ${exp}`);
    },
    toBeGreaterThanOrEqual(exp) {
      check(actual >= exp, `Expected ${actual} >= ${exp}`);
    },
    toBeLessThan(exp) {
      check(actual < exp, `Expected ${actual} < ${exp}`);
    },
    toBeLessThanOrEqual(exp) {
      check(actual <= exp, `Expected ${actual} <= ${exp}`);
    },
    toHaveLength(exp) {
      check(actual && actual.length === exp, `Expected length ${actual?.length} to be ${exp}`);
    },
    toContain(exp) {
      const ok = typeof actual === 'string' ? actual.includes(exp) : Array.isArray(actual) ? actual.includes(exp) : false;
      check(ok, `Expected ${JSON.stringify(actual)} to contain ${JSON.stringify(exp)}`);
    },
    toContainEqual(exp) {
      const ok = Array.isArray(actual) && actual.some((item) => deepMatches(item, exp));
      check(ok, `Expected array to contain equal ${JSON.stringify(exp)}`);
    },
    toMatch(exp) {
      const ok = exp instanceof RegExp ? exp.test(String(actual)) : String(actual).includes(String(exp));
      check(ok, `Expected ${JSON.stringify(actual)} to match ${exp}`);
    },
    toBeInstanceOf(cls) {
      check(actual instanceof cls, `Expected instance of ${cls?.name}`);
    },
    toThrow(expected) {
      let threw = false;
      let err;
      try {
        actual();
      } catch (e) {
        threw = true;
        err = e;
      }
      if (!threw) {
        check(false, 'Expected function to throw');
        return;
      }
      if (expected === undefined) {
        check(true, 'Thrown');
        return;
      }
      if (typeof expected === 'string') {
        check(String(err?.message ?? err).includes(expected), `Expected error "${err?.message}" to include "${expected}"`);
      } else if (expected instanceof RegExp) {
        check(expected.test(String(err?.message ?? err)), `Expected error "${err?.message}" to match ${expected}`);
      } else if (typeof expected === 'function') {
        check(err instanceof expected, `Expected error to be instance of ${expected.name}`);
      } else if (expected instanceof Error) {
        check(
          err instanceof expected.constructor && String(err?.message ?? '') === expected.message,
          `Expected ${expected.constructor.name}(${expected.message}), got ${err}`
        );
      } else {
        check(true, 'Thrown');
      }
    },
  };
  return api;
}

const expectFn = (actual) => makeExpect(actual, false);
expectFn.arrayContaining = (arr) => ({
  __jestAsymmetric: true,
  matches: (act) => Array.isArray(act) && arr.every((e) => act.some((a) => deepMatches(a, e))),
});
expectFn.objectContaining = (obj) => ({
  __jestAsymmetric: true,
  matches: (act) =>
    act && typeof act === 'object' && Object.entries(obj).every(([k, v]) => deepMatches(act[k], v)),
});
expectFn.anything = () => ({ __jestAsymmetric: true, matches: (act) => act !== null && act !== undefined });
expectFn.any = (cls) => ({
  __jestAsymmetric: true,
  matches: (act) => (cls === Number ? typeof act === 'number' : cls === String ? typeof act === 'string' : act instanceof cls),
});

const tests = [];
const describeStack = [];
const beforeEachStack = [[]];
const afterEachStack = [[]];

globalThis.expect = expectFn;
globalThis.describe = (name, fn) => {
  describeStack.push(name);
  beforeEachStack.push([...beforeEachStack[beforeEachStack.length - 1]]);
  afterEachStack.push([...afterEachStack[afterEachStack.length - 1]]);
  try {
    fn();
  } finally {
    describeStack.pop();
    beforeEachStack.pop();
    afterEachStack.pop();
  }
};
globalThis.xdescribe = globalThis.describe;
globalThis.beforeEach = (fn) => beforeEachStack[beforeEachStack.length - 1].push(fn);
globalThis.afterEach = (fn) => afterEachStack[afterEachStack.length - 1].push(fn);
const registerTest = (name, fn) => {
  const fullName = [...describeStack, name].join(' > ');
  tests.push({
    name: fullName,
    fn,
    beforeEach: [...beforeEachStack[beforeEachStack.length - 1]],
    afterEach: [...afterEachStack[afterEachStack.length - 1]],
  });
};
globalThis.test = registerTest;
globalThis.it = registerTest;
globalThis.xtest = registerTest;
globalThis.xit = registerTest;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polyglot-js-verify-'));
try {
  const copyAndPatchJs = (srcFile, dstFile, resolveBaseDir) => {
    let code = fs.readFileSync(srcFile, 'utf8');
    // Strip offline-unresolvable `@jest/globals` imports (helpers are already provided on globalThis).
    code = code.replace(/^\s*import\s+[\s\S]*?\s+from\s+['"]@jest\/globals['"]\s*;?\s*$/gm, '');
    code = code.replace(
      /(from\s+['"])(\.[^'"]+)(['"])/g,
      (_m, p1, rel, p3) => {
        const candidate = rel.endsWith('.js') || rel.endsWith('.mjs') ? rel : `${rel}.js`;
        const abs = path.resolve(resolveBaseDir, candidate);
        if (fs.existsSync(abs)) {
          return `${p1}${pathToFileURL(abs).href}${p3}`;
        }
        return `${p1}${rel}${p3}`;
      }
    );
    fs.writeFileSync(dstFile, code, 'utf8');
  };

  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ type: 'module' }) + '\n', 'utf8');
  for (const entry of fs.readdirSync(workDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:js|mjs|json)$/.test(entry.name) && entry.name !== 'package.json') {
      const src = path.join(workDir, entry.name);
      const dst = path.join(tmpDir, entry.name);
      if (entry.name.endsWith('.json')) {
        fs.copyFileSync(src, dst);
      } else {
        copyAndPatchJs(src, dst, tmpDir);
      }
    }
  }
  for (const entry of fs.readdirSync(workDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) {
      copyAndPatchJs(path.join(workDir, entry.name), path.join(tmpDir, entry.name), tmpDir);
    }
  }

  for (const sf of specFiles) {
    const patchedSpec = path.join(tmpDir, sf);
    copyAndPatchJs(path.join(verifierDir, sf), patchedSpec, tmpDir);
    await import(pathToFileURL(patchedSpec).href);
  }

  let passed = 0;
  const failures = [];
  for (const t of tests) {
    try {
      for (const hook of t.beforeEach) await hook();
      await t.fn();
      for (const hook of t.afterEach) await hook();
      passed++;
    } catch (err) {
      failures.push(`${t.name}: ${err?.message || String(err)}`);
    }
  }
  const ok = tests.length > 0 && failures.length === 0;
  console.log(
    JSON.stringify({
      passed: ok,
      tests_run: tests.length,
      passed_count: passed,
      failed_count: failures.length,
      failures: failures.slice(0, 5),
    })
  );
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.log(JSON.stringify({ passed: false, error: err?.stack || String(err) }));
  process.exit(1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
'''

VERIFY_POLYGLOT_CPP_SCRIPT = r'''#!/usr/bin/env bash
set -euo pipefail
VERIFIER_DIR="${1:-/verifier}"
TMP_BIN="/tmp/polyglot_cpp_test_$$"
trap 'rm -f "$TMP_BIN"' EXIT

SRC_FILES=()
for f in *.cpp; do
  [ -f "$f" ] || continue
  case "$f" in
    *_test.cpp|*Test.cpp|tests-main.cpp) continue ;;
  esac
  SRC_FILES+=("$f")
done

TEST_FILES=()
for f in "$VERIFIER_DIR"/*_test.cpp "$VERIFIER_DIR"/*Test.cpp; do
  [ -f "$f" ] && TEST_FILES+=("$f")
done
if [ -f "$VERIFIER_DIR/test/tests-main.cpp" ]; then
  TEST_FILES+=("$VERIFIER_DIR/test/tests-main.cpp")
fi

if [ "${#TEST_FILES[@]}" -eq 0 ]; then
  echo '{"passed": false, "error": "no C++ test files found in verifier"}'
  exit 1
fi

g++ -std=c++17 -O1 -DEXERCISM_RUN_ALL_TESTS -I. -I"$VERIFIER_DIR" -I"$VERIFIER_DIR/test" \
  "${SRC_FILES[@]}" "${TEST_FILES[@]}" -o "$TMP_BIN"
"$TMP_BIN"
'''

VERIFY_HUMANEVALX_JS_SCRIPT = r'''#!/usr/bin/env node
/**
 * Strict Node 20 ESM verifier for HumanEval-X JavaScript tasks.
 * Overrides `console.assert` to throw on falsy assertions and verifies >= 1 assertion executes.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testPath = path.resolve(process.argv[2] || '/verifier/test.js');
const solPath = path.resolve(process.argv[3] || '/app/solution.js');

if (!fs.existsSync(solPath)) {
  console.log(JSON.stringify({ passed: false, error: `missing ${path.basename(solPath)}` }));
  process.exit(1);
}
if (!fs.existsSync(testPath)) {
  console.log(JSON.stringify({ passed: false, error: `missing ${path.basename(testPath)}` }));
  process.exit(1);
}

const rawSol = fs.readFileSync(solPath, 'utf8');
const rawTest = fs.readFileSync(testPath, 'utf8');

// Hoist top-level ESM imports and strip `export` modifiers so agent can write either ESM or plain JS.
const importLines = [];
const bodyLines = [];
for (const line of rawSol.split(/\r?\n/)) {
  if (/^\s*import\s+/.test(line)) {
    importLines.push(line);
  } else {
    let cleaned = line
      .replace(/^\s*export\s+default\s+/, '')
      .replace(/^\s*export\s+(?=(?:const|let|var|function|async\s+function|class)\b)/, '');
    if (/^\s*export\s*\{[^}]*\}\s*;?\s*$/.test(cleaned)) {
      continue;
    }
    bodyLines.push(cleaned);
  }
}

const harness = `${importLines.join('\n')}
let __hxAsserts = 0;
const __origAssert = console.assert.bind(console);
console.assert = (cond, ...args) => {
  __hxAsserts += 1;
  if (!cond) {
    const detail = args.length ? ': ' + args.map((x) => String(x)).join(' ') : '';
    throw new Error('Assertion #' + __hxAsserts + ' failed' + detail);
  }
};
${bodyLines.join('\n')}

${rawTest}

if (__hxAsserts <= 0) {
  throw new Error('No assertions executed');
}
console.log(JSON.stringify({ passed: true, assertions_passed: __hxAsserts }));
`;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hx-js-verify-'));
try {
  const runnerPath = path.join(tmpDir, 'run.mjs');
  fs.writeFileSync(runnerPath, harness, 'utf8');
  const proc = spawnSync(process.execPath, [runnerPath], {
    cwd: tmpDir,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (proc.error) {
    console.log(JSON.stringify({ passed: false, error: String(proc.error.message || proc.error) }));
    process.exit(1);
  }
  if (proc.status === 0) {
    const lines = (proc.stdout || '').trim().split(/\r?\n/).filter(Boolean);
    const last = lines[lines.length - 1] || '{"passed": true}';
    console.log(last);
    process.exit(0);
  }
  const errMsg = ((proc.stderr || '') + '\n' + (proc.stdout || '')).trim().slice(-400);
  console.log(JSON.stringify({ passed: false, error: errMsg || `exit ${proc.status}` }));
  process.exit(1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
'''

VERIFY_HUMANEVALX_CPP_SCRIPT = r'''#!/usr/bin/env bash
set -euo pipefail
TEST_MAIN="${1:-/verifier/test_main.cpp}"
SOL_FILE="${2:-/app/solution.cpp}"

if [ ! -f "$SOL_FILE" ]; then
  echo '{"passed": false, "error": "missing solution.cpp"}'
  exit 1
fi
if [ ! -f "$TEST_MAIN" ]; then
  echo '{"passed": false, "error": "missing test_main.cpp"}'
  exit 1
fi

TMP_DIR="$(mktemp -d /tmp/hx_cpp_verify_XXXXXX)"
trap 'rm -rf "$TMP_DIR"' EXIT

COMBINED="$TMP_DIR/combined.cpp"
BIN="$TMP_DIR/test_bin"

cat "$SOL_FILE" > "$COMBINED"
printf '\n\n' >> "$COMBINED"
cat "$TEST_MAIN" >> "$COMBINED"

if ! g++ -std=c++17 -O1 "$COMBINED" -o "$BIN" 2>"$TMP_DIR/compile.err"; then
  python3 -c '
import json, pathlib
msg = pathlib.Path("'"$TMP_DIR/compile.err"'").read_text(encoding="utf-8", errors="replace").strip()[-400:]
print(json.dumps({"passed": False, "stage": "compile", "error": msg}))
'
  exit 1
fi

if timeout 15 "$BIN" >"$TMP_DIR/run.out" 2>"$TMP_DIR/run.err"; then
  echo '{"passed": true}'
  exit 0
else
  python3 -c '
import json, pathlib
msg = (pathlib.Path("'"$TMP_DIR/run.err"'").read_text(encoding="utf-8", errors="replace") + "\n" + pathlib.Path("'"$TMP_DIR/run.out"'").read_text(encoding="utf-8", errors="replace")).strip()[-400:]
print(json.dumps({"passed": False, "stage": "runtime", "error": msg or "assertion failed"}))
'
  exit 1
fi
'''

VERIFY_SYNTH_LONG_CONTEXT_SCRIPT = r'''#!/usr/bin/env python3
"""Strict single-line exact-match verifier for synthetic long-context aggregation (`answer.txt`).

Enforces exact `answer.txt` output discipline:
  - Rejects missing/empty files, `TODO` placeholders, markdown fences, multi-line prose dumps,
    and verbose explanatory prefixes.
  - Verifies exact typed equality (`integer`, `decimal`, `exact_string`, `sorted_list`).
"""
import json
import math
import re
import sys
from pathlib import Path

oracle_path = Path(sys.argv[1]).resolve()
ans_path = Path(sys.argv[2]).resolve()

if not ans_path.is_file():
    print(json.dumps({"passed": False, "error": f"missing {ans_path.name}"}))
    sys.exit(1)

raw = ans_path.read_text(encoding="utf-8", errors="replace").strip()
if not raw:
    print(json.dumps({"passed": False, "error": "empty answer.txt"}))
    sys.exit(1)

if raw.upper() in ("TODO", "TBD", "N/A", "NONE"):
    print(json.dumps({"passed": False, "error": "placeholder answer.txt"}))
    sys.exit(1)

if "```" in raw:
    print(json.dumps({"passed": False, "error": "markdown fences are not allowed in answer.txt; write only the exact value"}))
    sys.exit(1)

non_empty_lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
if len(non_empty_lines) != 1:
    print(json.dumps({"passed": False, "error": f"answer.txt must contain exactly one non-empty line, got {len(non_empty_lines)}"}))
    sys.exit(1)

pred = non_empty_lines[0]
if len(pred) > 120:
    print(json.dumps({"passed": False, "error": "answer.txt must contain only the concise final value, not prose"}))
    sys.exit(1)

if re.match(r"^(?:the\s+answer\s+is|answer\s*:|final\s+answer\s*:|result\s*:)", pred, flags=re.I):
    print(json.dumps({"passed": False, "error": "write only the bare final value without prose prefix"}))
    sys.exit(1)

oracle = json.loads(oracle_path.read_text(encoding="utf-8"))
atype = str(oracle["answer_type"]).strip()
expected = oracle["expected"]

passed = False
if atype == "integer":
    cleaned = pred.replace(",", "")
    if re.fullmatch(r"-?\d+", cleaned):
        passed = int(cleaned) == int(expected)
elif atype == "decimal":
    cleaned = pred.lstrip("$").replace(",", "")
    if re.fullmatch(r"-?\d+(?:\.\d+)?", cleaned):
        val = float(cleaned)
        passed = math.isfinite(val) and math.isclose(val, float(expected), rel_tol=1e-6, abs_tol=1e-2)
elif atype == "exact_string":
    p_norm = re.sub(r"\s+", " ", pred).strip().strip("\"'`")
    e_norm = re.sub(r"\s+", " ", str(expected)).strip()
    passed = p_norm.lower() == e_norm.lower()
elif atype == "sorted_list":
    p_items = [x.strip().lower() for x in pred.split(",") if x.strip()]
    e_items = [str(x).strip().lower() for x in expected]
    passed = p_items == sorted(e_items)
else:
    print(json.dumps({"passed": False, "error": f"unknown answer_type: {atype}"}))
    sys.exit(1)

print(json.dumps({"passed": passed, "answer_type": atype, "pred": pred[:80]}, ensure_ascii=False))
sys.exit(0 if passed else 1)
'''


def write_v14_verifiers(verifiers_dir: Path) -> dict[str, Path]:
    verifiers_dir.mkdir(parents=True, exist_ok=True)
    specs = {
        "polyglot_js": ("verify_polyglot_js.mjs", VERIFY_POLYGLOT_JS_SCRIPT),
        "polyglot_cpp": ("verify_polyglot_cpp.sh", VERIFY_POLYGLOT_CPP_SCRIPT),
        "humanevalx_js": ("verify_humanevalx_js.mjs", VERIFY_HUMANEVALX_JS_SCRIPT),
        "humanevalx_cpp": ("verify_humanevalx_cpp.sh", VERIFY_HUMANEVALX_CPP_SCRIPT),
        "synth_long_context": ("verify_synth_long_context.py", VERIFY_SYNTH_LONG_CONTEXT_SCRIPT),
    }
    out: dict[str, Path] = {}
    for key, (fname, body) in specs.items():
        p = verifiers_dir / fname
        p.write_text(body.lstrip(), encoding="utf-8")
        p.chmod(0o755)
        out[key] = p
    return out


# --------------------------------------------------------------------------- Polyglot Decontamination Helper


def is_polyglot_excluded(
    excl: Any,
    *,
    slug: str,
    lang: str,
    task_id: str,
    source_group: str,
    prompt_text: str = "",
) -> str | None:
    """Fail-closed check blocking all 225 aider_polyglot slugs, bare exercise names, and held exclusions."""
    if excl is None or not hasattr(excl, "match"):
        raise ValueError("ExclusionIndex is required for fail-closed polyglot decontamination")

    norm_slug = str(slug or "").strip().lower()
    hyph = norm_slug.replace("_", "-")
    snake = norm_slug.replace("-", "_")

    if hasattr(excl, "is_aider_polyglot_excluded"):
        hit = excl.is_aider_polyglot_excluded(norm_slug, lang=lang)
        if hit is not None:
            return f"aider_polyglot:{hit}"

    cand_keys = [
        task_id,
        source_group,
        norm_slug,
        hyph,
        snake,
        f"polyglot_{lang}_{hyph}",
        f"polyglot_{lang}_{snake}",
        f"aider_polyglot_{lang}_{hyph}",
        f"aider-polyglot:polyglot_{lang}_{hyph}",
    ]
    for other_lang in ("cpp", "go", "java", "javascript", "python", "rust"):
        cand_keys.append(f"polyglot_{other_lang}_{hyph}")
        cand_keys.append(f"aider_polyglot_{other_lang}_{hyph}")
        cand_keys.append(f"aider-polyglot:polyglot_{other_lang}_{hyph}")

    hit = excl.match(*cand_keys)
    if hit is not None:
        return f"id:{hit}"

    if hasattr(excl, "match_normalized_id"):
        nhit = excl.match_normalized_id(*cand_keys)
        if nhit is not None:
            return f"norm_id:{nhit}"

    if prompt_text and hasattr(excl, "match_prompt"):
        phit = excl.match_prompt(prompt_text)
        if phit is not None:
            return f"prompt:{phit}"

    return None


# --------------------------------------------------------------------------- Adapter 1: Polyglot JS (Exercism Non-Heldout + HumanEval-X JS)


def _batch_verify_exercism_js_in_docker(
    candidates: list[dict[str, Any]],
    verify_js_mjs: Path,
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "ex_js_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy2(verify_js_mjs, work / "verify_polyglot_js.mjs")

    manifest: list[str] = []
    for c in candidates:
        slug = c["slug"]
        cdir = work / slug
        ws_cold = cdir / "cold"
        ws_gold = cdir / "gold"
        vdir = cdir / "ver"
        ws_cold.mkdir(parents=True, exist_ok=True)
        ws_gold.mkdir(parents=True, exist_ok=True)
        vdir.mkdir(parents=True, exist_ok=True)
        for rel, content in c["starter_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            for base in (ws_cold, ws_gold):
                dst = base / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(content)
        for rel, content in c["gold_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = ws_gold / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(content)
        for rel, content in c["test_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = vdir / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(content)
        manifest.append(slug)
    _save_json(work / "manifest.json", manifest)

    driver = r'''
import json, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

slugs = json.loads(Path("/work/manifest.json").read_text(encoding="utf-8"))

def check_one(slug):
    cdir = Path("/work") / slug
    p_cold = subprocess.run(
        ["node", "/work/verify_polyglot_js.mjs", str(cdir / "ver")],
        cwd=str(cdir / "cold"),
        capture_output=True,
        text=True,
        timeout=15,
    )
    if p_cold.returncode == 0:
        return None
    p_gold = subprocess.run(
        ["node", "/work/verify_polyglot_js.mjs", str(cdir / "ver")],
        cwd=str(cdir / "gold"),
        capture_output=True,
        text=True,
        timeout=20,
    )
    return slug if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=8) as ex:
    passed = [x for x in ex.map(check_one, slugs) if x]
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


def _batch_verify_humanevalx_js_in_docker(
    candidates: list[dict[str, Any]],
    verify_hx_js_mjs: Path,
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "hx_js_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy2(verify_hx_js_mjs, work / "verify_humanevalx_js.mjs")
    _save_json(
        work / "candidates.json",
        [
            {"oid": c["oid"], "stub": c["stub"], "gold": c["gold"], "test": c["test"]}
            for c in candidates
        ],
    )
    driver = r'''
import json, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))

def check_one(item):
    with tempfile.TemporaryDirectory(prefix="hxjs_") as td:
        p = Path(td)
        tp = p / "test.js"
        tp.write_text(item["test"], encoding="utf-8")
        sp = p / "stub.js"
        sp.write_text(item["stub"], encoding="utf-8")
        p_cold = subprocess.run(
            ["node", "/work/verify_humanevalx_js.mjs", str(tp), str(sp)],
            capture_output=True, text=True, timeout=12,
        )
        if p_cold.returncode == 0:
            return None
        gp = p / "gold.js"
        gp.write_text(item["gold"], encoding="utf-8")
        p_gold = subprocess.run(
            ["node", "/work/verify_humanevalx_js.mjs", str(tp), str(gp)],
            capture_output=True, text=True, timeout=12,
        )
        return item["oid"] if p_gold.returncode == 0 else None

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


def _load_exercism_tarball(lang: str, hf_tmp: Path) -> dict[str, dict[str, bytes]]:
    tar_path = hf_tmp / f"exercism_{lang}_main.tar.gz"
    if not tar_path.is_file():
        _download_file(f"https://codeload.github.com/exercism/{lang}/tar.gz/refs/heads/main", tar_path)
    by_slug: dict[str, dict[str, bytes]] = defaultdict(dict)
    with tarfile.open(tar_path, mode="r:gz") as tf:
        for m in tf.getmembers():
            if not m.isfile():
                continue
            parts = m.name.split("/")
            if len(parts) >= 5 and parts[1] == "exercises" and parts[2] == "practice":
                slug = parts[3]
                rel = "/".join(parts[4:])
                fobj = tf.extractfile(m)
                if fobj is not None:
                    by_slug[slug][rel] = fobj.read()
    return by_slug


def _compose_exercism_instructions(slug: str, files: dict[str, bytes]) -> str:
    sections: list[str] = [f"# {slug}\n"]
    for doc_rel in (".docs/introduction.md", ".docs/instructions.md", ".docs/instructions.append.md"):
        if doc_rel in files:
            txt = files[doc_rel].decode("utf-8", errors="replace").strip()
            if txt:
                sections.append(txt)
    return "\n\n".join(sections).strip() + "\n"


def _build_humanevalx_js_stub(declaration: str) -> str:
    decl = str(declaration or "").rstrip()
    if decl.endswith("{"):
        return decl + "\n  throw new Error('Not implemented');\n};\n"
    return decl + "\n"


def stream_polyglot_js(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_js_mjs: Path,
    verify_hx_js_mjs: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
    exercism_cap: int = 30,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Stream strictly decontaminated, Docker-verified Node ESM / JS coding tasks."""
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()
    sub_counts = Counter()

    # --- Sub-source 1: Exercism non-heldout JavaScript (multi-file ESM + Jest-style specs)
    ex_target = min(quota, max(0, exercism_cap))
    if ex_target > 0:
        try:
            by_slug = _load_exercism_tarball("javascript", hf_tmp)
        except Exception as exc:
            by_slug = {}
            skipped[f"exercism_download_err:{type(exc).__name__}"] += 1

        slugs = sorted(by_slug.keys())
        rng.shuffle(slugs)
        ex_cands: list[dict[str, Any]] = []
        for slug in slugs:
            files = by_slug[slug]
            cfg_raw = files.get(".meta/config.json")
            if not cfg_raw:
                skipped["ex_no_config"] += 1
                continue
            try:
                cfg = json.loads(cfg_raw.decode("utf-8", errors="replace"))
            except Exception:
                skipped["ex_bad_config"] += 1
                continue
            fcfg = cfg.get("files") or {}
            sol_rels = [str(x) for x in (fcfg.get("solution") or []) if str(x).endswith(".js")]
            test_rels = [str(x) for x in (fcfg.get("test") or []) if str(x).endswith(".js")]
            ex_rels = [str(x) for x in (fcfg.get("example") or []) if str(x).endswith(".js")]
            if not sol_rels or not test_rels or not ex_rels:
                skipped["ex_missing_cfg_files"] += 1
                continue
            if len(sol_rels) != len(ex_rels):
                skipped["ex_multi_example_mismatch"] += 1
                continue
            if not all(r in files for r in sol_rels + test_rels + ex_rels):
                skipped["ex_missing_tar_files"] += 1
                continue

            instructions = _compose_exercism_instructions(slug, files)
            if len(instructions) < 80:
                skipped["ex_short_instructions"] += 1
                continue

            tid = f"se_poly_js_ex_{re.sub(r'[^A-Za-z0-9_]+', '_', slug)}"
            sg = f"polyglot-exercism:javascript:{slug}"
            canon = f"exercism:javascript:{slug}"
            if is_polyglot_excluded(excl, slug=slug, lang="javascript", task_id=tid, source_group=sg, prompt_text=instructions):
                skipped["ex_excluded_aider_or_held"] += 1
                continue
            if seen.is_seen(tid, sg, canon):
                skipped["ex_seen"] += 1
                continue
            if evolve_ingest.detect_offline_network_requirement(
                instructions,
                "\n".join(files[r].decode("utf-8", errors="replace") for r in test_rels),
            ):
                skipped["ex_live_network"] += 1
                continue

            starter_files: dict[str, bytes] = {}
            for r in sol_rels:
                starter_files[r] = files[r]
            for extra in ("package.json", "babel.config.js"):
                if extra in files:
                    starter_files[extra] = files[extra]
            if "package.json" not in starter_files:
                starter_files["package.json"] = (json.dumps({"type": "module"}, indent=2) + "\n").encode("utf-8")

            gold_files = {sol_r: files[ex_r] for sol_r, ex_r in zip(sol_rels, ex_rels)}
            test_files = {Path(r).name: files[r] for r in test_rels}

            ex_cands.append(
                {
                    "slug": slug,
                    "tid": tid,
                    "sg": sg,
                    "canon": canon,
                    "instructions": instructions,
                    "sol_rels": sol_rels,
                    "starter_files": starter_files,
                    "gold_files": gold_files,
                    "test_files": test_files,
                }
            )

        passed_slugs = _batch_verify_exercism_js_in_docker(ex_cands, verify_js_mjs, docker_image, hf_tmp)
        for c in ex_cands:
            if len(tasks) >= ex_target:
                break
            if c["slug"] not in passed_slugs:
                skipped["ex_docker_verify_failed"] += 1
                continue
            tid = c["tid"]
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            for rel, content in c["starter_files"].items():
                safe = _safe_rel_path(rel)
                if safe is None:
                    continue
                dst = ws / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(content)
            (ws / "INSTRUCTIONS.md").write_text(
                c["instructions"]
                + "\n## Workspace & Verification Notes\n\n"
                + f"Implement the complete ESM JavaScript solution in {', '.join(f'`{r}`' for r in c['sol_rels'])}.\n"
                + "Test all edge cases and error conditions with `node` (using a scratch script in `/tmp`) without leaving scratch files inside `/app`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init polyglot js exercism {tid}")

            ver_dir = oracle_dir / tid
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            ver_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(verify_js_mjs, ver_dir / "verify_polyglot_js.mjs")
            for fname, content in c["test_files"].items():
                (ver_dir / fname).write_bytes(content)

            tasks.append(
                {
                    "id": tid,
                    "domain": "software-engineering",
                    "taskFamily": "polyglot_js:exercism",
                    "sourceGroup": c["sg"],
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "docker",
                    "dockerImage": docker_image,
                    "containerWorkdir": "/app",
                    "sourceDir": str(ws),
                    "verifierDir": str(ver_dir),
                    "verifierCommand": shlex.join(["node", "/verifier/verify_polyglot_js.mjs", "/verifier"]),
                    "prompt": (
                        f"Polyglot JavaScript (ESM) engineering task (`{c['slug']}`): Read `INSTRUCTIONS.md` and the starter "
                        f"files ({', '.join(c['sol_rels'])}) in `/app`, implement the complete specification and all edge cases "
                        "using clean ES modules, and verify with Node before finishing."
                    ),
                    "tags": ["polyglot", "javascript", "esm", "node", "coding", "software-engineering"],
                    "packages": ["lang-typescript"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": c["sg"], "canonical_key": c["canon"], "source": "polyglot_js"})
            sub_counts["exercism_js"] += 1

    # --- Sub-source 2: THUDM/humaneval-x JavaScript (fill remaining quota)
    need_hx = quota - len(tasks)
    if need_hx > 0:
        hx_path = hf_tmp / "humanevalx_js.jsonl"
        if not hx_path.is_file():
            _download_file(
                "https://huggingface.co/datasets/THUDM/humaneval-x/resolve/main/data/js/data/humaneval.jsonl",
                hx_path,
            )
        raw_rows = [json.loads(ln) for ln in hx_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        rng.shuffle(raw_rows)
        hx_cands: list[dict[str, Any]] = []
        probe_limit = min(len(raw_rows), max(need_hx * 2, need_hx + 25))
        for row in raw_rows:
            if len(hx_cands) >= probe_limit:
                break
            oid = str(row.get("task_id") or "").strip()
            num = oid.split("/")[-1]
            decl = str(row.get("declaration") or "")
            prompt_txt = str(row.get("prompt") or "").strip()
            canon_sol = str(row.get("canonical_solution") or "")
            test_js = str(row.get("test") or "").strip()
            ex_test = str(row.get("example_test") or "").strip()
            if not oid or not decl or not canon_sol or not test_js:
                skipped["hx_malformed"] += 1
                continue
            tid = f"se_poly_js_hx_{num}"
            sg = f"polyglot-humanevalx:javascript:{num}"
            canon_key = f"humanevalx:js:{oid}"
            if is_polyglot_excluded(excl, slug=f"humanevalx_js_{num}", lang="javascript", task_id=tid, source_group=sg, prompt_text=prompt_txt):
                skipped["hx_excluded"] += 1
                continue
            if seen.is_seen(tid, sg, canon_key, oid):
                skipped["hx_seen"] += 1
                continue
            stub = _build_humanevalx_js_stub(decl)
            gold = decl + canon_sol
            hx_cands.append(
                {
                    "oid": oid,
                    "num": num,
                    "tid": tid,
                    "sg": sg,
                    "canon_key": canon_key,
                    "prompt": prompt_txt,
                    "decl": decl,
                    "example_test": ex_test,
                    "stub": stub,
                    "gold": gold,
                    "test": test_js,
                }
            )

        passed_oids = _batch_verify_humanevalx_js_in_docker(hx_cands, verify_hx_js_mjs, docker_image, hf_tmp)
        for c in hx_cands:
            if len(tasks) >= quota:
                break
            if c["oid"] not in passed_oids:
                skipped["hx_docker_verify_failed"] += 1
                continue
            tid = c["tid"]
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "package.json").write_text(json.dumps({"type": "module"}, indent=2) + "\n", encoding="utf-8")
            (ws / "solution.js").write_text(c["stub"], encoding="utf-8")
            (ws / "INSTRUCTIONS.md").write_text(
                f"# JavaScript Algorithmic Engineering Task ({c['oid']})\n\n"
                f"## Specification\n\n```javascript\n{c['prompt']}\n```\n\n"
                + (f"## Example Checks\n\n```javascript\n{c['example_test']}\n```\n\n" if c["example_test"] else "")
                + "## Output Contract\n\n"
                + "Implement the complete JavaScript function in `/app/solution.js` keeping the exact function name and signature.\n"
                + "Verify edge cases with `node` before finishing.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init polyglot js humanevalx {tid}")

            ver_dir = oracle_dir / tid
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            ver_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(verify_hx_js_mjs, ver_dir / "verify_humanevalx_js.mjs")
            (ver_dir / "test.js").write_text(c["test"] + "\n", encoding="utf-8")

            tasks.append(
                {
                    "id": tid,
                    "domain": "software-engineering",
                    "taskFamily": "polyglot_js:humanevalx",
                    "sourceGroup": c["sg"],
                    "split": "train",
                    "difficulty": "medium",
                    "sandbox": "docker",
                    "dockerImage": docker_image,
                    "containerWorkdir": "/app",
                    "sourceDir": str(ws),
                    "verifierDir": str(ver_dir),
                    "verifierCommand": shlex.join(["node", "/verifier/verify_humanevalx_js.mjs", "/verifier/test.js", "/app/solution.js"]),
                    "prompt": (
                        f"Polyglot JavaScript coding task ({c['oid']}): Read `INSTRUCTIONS.md`, implement the exact requested "
                        "function and edge cases in `/app/solution.js`, and test thoroughly with Node."
                    ),
                    "tags": ["polyglot", "javascript", "node", "coding", "software-engineering"],
                    "packages": ["lang-typescript"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": c["sg"], "canonical_key": c["canon_key"], "source": "polyglot_js"})
            sub_counts["humanevalx_js"] += 1

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_subsource": dict(sub_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- Adapter 2: Polyglot C++17 (Exercism Non-Heldout + HumanEval-X C++)


def _batch_verify_exercism_cpp_in_docker(
    candidates: list[dict[str, Any]],
    verify_cpp_sh: Path,
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "ex_cpp_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy2(verify_cpp_sh, work / "verify_polyglot_cpp.sh")

    manifest: list[str] = []
    for c in candidates:
        slug = c["slug"]
        cdir = work / slug
        ws_cold = cdir / "cold"
        ws_gold = cdir / "gold"
        vdir = cdir / "ver"
        ws_cold.mkdir(parents=True, exist_ok=True)
        ws_gold.mkdir(parents=True, exist_ok=True)
        vdir.mkdir(parents=True, exist_ok=True)
        for rel, content in c["starter_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            for base in (ws_cold, ws_gold):
                dst = base / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(content)
        for rel, content in c["gold_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = ws_gold / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(content)
        for rel, content in c["test_files"].items():
            safe = _safe_rel_path(rel)
            if safe is None:
                continue
            dst = vdir / safe
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(content)
        manifest.append(slug)
    _save_json(work / "manifest.json", manifest)

    driver = r'''
import json, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

slugs = json.loads(Path("/work/manifest.json").read_text(encoding="utf-8"))

def check_one(slug):
    cdir = Path("/work") / slug
    p_cold = subprocess.run(
        ["bash", "/work/verify_polyglot_cpp.sh", str(cdir / "ver")],
        cwd=str(cdir / "cold"),
        capture_output=True,
        text=True,
        timeout=25,
    )
    if p_cold.returncode == 0:
        return None
    p_gold = subprocess.run(
        ["bash", "/work/verify_polyglot_cpp.sh", str(cdir / "ver")],
        cwd=str(cdir / "gold"),
        capture_output=True,
        text=True,
        timeout=35,
    )
    return slug if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=6) as ex:
    passed = [x for x in ex.map(check_one, slugs) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=360,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def _batch_verify_humanevalx_cpp_in_docker(
    candidates: list[dict[str, Any]],
    verify_hx_cpp_sh: Path,
    docker_image: str,
    tmp_dir: Path,
) -> set[str]:
    if not candidates:
        return set()
    work = tmp_dir / "hx_cpp_batch_verify"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy2(verify_hx_cpp_sh, work / "verify_humanevalx_cpp.sh")
    _save_json(
        work / "candidates.json",
        [
            {"oid": c["oid"], "stub": c["stub"], "gold": c["gold"], "test": c["test"]}
            for c in candidates
        ],
    )
    driver = r'''
import json, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

items = json.loads(Path("/work/candidates.json").read_text(encoding="utf-8"))

def check_one(item):
    with tempfile.TemporaryDirectory(prefix="hxcpp_") as td:
        p = Path(td)
        tp = p / "test_main.cpp"
        tp.write_text(item["test"], encoding="utf-8")
        sp = p / "stub.cpp"
        sp.write_text(item["stub"], encoding="utf-8")
        p_cold = subprocess.run(
            ["bash", "/work/verify_humanevalx_cpp.sh", str(tp), str(sp)],
            capture_output=True, text=True, timeout=20,
        )
        if p_cold.returncode == 0:
            return None
        gp = p / "gold.cpp"
        gp.write_text(item["gold"], encoding="utf-8")
        p_gold = subprocess.run(
            ["bash", "/work/verify_humanevalx_cpp.sh", str(tp), str(gp)],
            capture_output=True, text=True, timeout=25,
        )
        return item["oid"] if p_gold.returncode == 0 else None

with ThreadPoolExecutor(max_workers=6) as ex:
    passed = [x for x in ex.map(check_one, items) if x]
Path("/work/passed.json").write_text(json.dumps(passed), encoding="utf-8")
'''
    (work / "driver.py").write_text(driver.lstrip(), encoding="utf-8")
    proc = subprocess.run(
        ["docker", "run", "--rm", "--network=none", "-v", f"{work}:/work", docker_image, "python3", "/work/driver.py"],
        capture_output=True,
        text=True,
        timeout=360,
        check=False,
    )
    if proc.returncode != 0 or not (work / "passed.json").is_file():
        return set()
    return set(json.loads((work / "passed.json").read_text(encoding="utf-8")))


def _build_humanevalx_cpp_stub(declaration: str) -> str:
    decl = str(declaration or "").rstrip()
    prefix = "#include <stdexcept>\n" if "<stdexcept>" not in decl else ""
    if decl.endswith("{"):
        return prefix + decl + '\n    throw std::runtime_error("Not implemented");\n}\n'
    return prefix + decl + "\n"


def stream_polyglot_cpp(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_cpp_sh: Path,
    verify_hx_cpp_sh: Path,
    excl: Any,
    seen: Any,
    docker_image: str,
    rng: random.Random,
    hf_tmp: Path,
    exercism_cap: int = 25,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Stream strictly decontaminated, Docker-verified C++17 coding tasks."""
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}

    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    skipped = Counter()
    sub_counts = Counter()

    # --- Sub-source 1: Exercism non-heldout C++17 (header + source + Catch2 tests)
    ex_target = min(quota, max(0, exercism_cap))
    if ex_target > 0:
        try:
            by_slug = _load_exercism_tarball("cpp", hf_tmp)
        except Exception as exc:
            by_slug = {}
            skipped[f"exercism_download_err:{type(exc).__name__}"] += 1

        slugs = sorted(by_slug.keys())
        rng.shuffle(slugs)
        ex_cands: list[dict[str, Any]] = []
        for slug in slugs:
            files = by_slug[slug]
            cfg_raw = files.get(".meta/config.json")
            if not cfg_raw:
                skipped["ex_no_config"] += 1
                continue
            try:
                cfg = json.loads(cfg_raw.decode("utf-8", errors="replace"))
            except Exception:
                skipped["ex_bad_config"] += 1
                continue
            fcfg = cfg.get("files") or {}
            sol_rels = [str(x) for x in (fcfg.get("solution") or []) if str(x).endswith((".cpp", ".h", ".hpp"))]
            test_rels = [str(x) for x in (fcfg.get("test") or []) if str(x).endswith((".cpp", ".h", ".hpp"))]
            ex_rels = [str(x) for x in (fcfg.get("example") or []) if str(x).endswith((".cpp", ".h", ".hpp"))]
            if not sol_rels or not test_rels or not ex_rels:
                skipped["ex_missing_cfg_files"] += 1
                continue
            if not all(r in files for r in sol_rels + test_rels + ex_rels):
                skipped["ex_missing_tar_files"] += 1
                continue

            # Map example files (.meta/example.h -> <slug>.h, .meta/example.cpp -> <slug>.cpp)
            gold_files: dict[str, bytes] = {}
            sol_by_ext = {Path(r).suffix: r for r in sol_rels}
            for er in ex_rels:
                ext = Path(er).suffix
                if ext in sol_by_ext:
                    gold_files[sol_by_ext[ext]] = files[er]
            if not gold_files:
                skipped["ex_gold_map_failed"] += 1
                continue

            instructions = _compose_exercism_instructions(slug, files)
            if len(instructions) < 80:
                skipped["ex_short_instructions"] += 1
                continue

            tid = f"se_poly_cpp_ex_{re.sub(r'[^A-Za-z0-9_]+', '_', slug)}"
            sg = f"polyglot-exercism:cpp:{slug}"
            canon = f"exercism:cpp:{slug}"
            if is_polyglot_excluded(excl, slug=slug, lang="cpp", task_id=tid, source_group=sg, prompt_text=instructions):
                skipped["ex_excluded_aider_or_held"] += 1
                continue
            if seen.is_seen(tid, sg, canon):
                skipped["ex_seen"] += 1
                continue

            starter_files: dict[str, bytes] = {r: files[r] for r in sol_rels}
            if "CMakeLists.txt" in files:
                starter_files["CMakeLists.txt"] = files["CMakeLists.txt"]

            test_files: dict[str, bytes] = {r: files[r] for r in test_rels}
            for rel, content in files.items():
                if rel.startswith("test/"):
                    test_files[rel] = content

            ex_cands.append(
                {
                    "slug": slug,
                    "tid": tid,
                    "sg": sg,
                    "canon": canon,
                    "instructions": instructions,
                    "sol_rels": sol_rels,
                    "starter_files": starter_files,
                    "gold_files": gold_files,
                    "test_files": test_files,
                }
            )

        passed_slugs = _batch_verify_exercism_cpp_in_docker(ex_cands, verify_cpp_sh, docker_image, hf_tmp)
        for c in ex_cands:
            if len(tasks) >= ex_target:
                break
            if c["slug"] not in passed_slugs:
                skipped["ex_docker_verify_failed"] += 1
                continue
            tid = c["tid"]
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            for rel, content in c["starter_files"].items():
                safe = _safe_rel_path(rel)
                if safe is None:
                    continue
                dst = ws / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(content)
            (ws / "INSTRUCTIONS.md").write_text(
                c["instructions"]
                + "\n## Workspace & Build Notes\n\n"
                + f"Implement the complete C++17 solution in {', '.join(f'`{r}`' for r in c['sol_rels'])}.\n"
                + "Compile and test with `g++ -std=c++17` using a scratch test driver in `/tmp`, and do NOT leave scratch `.cpp` or `main()` files inside `/app`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init polyglot cpp exercism {tid}")

            ver_dir = oracle_dir / tid
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            ver_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(verify_cpp_sh, ver_dir / "verify_polyglot_cpp.sh")
            for rel, content in c["test_files"].items():
                safe = _safe_rel_path(rel)
                if safe is None:
                    continue
                dst = ver_dir / safe
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(content)

            tasks.append(
                {
                    "id": tid,
                    "domain": "software-engineering",
                    "taskFamily": "polyglot_cpp:exercism",
                    "sourceGroup": c["sg"],
                    "split": "train",
                    "difficulty": "hard",
                    "sandbox": "docker",
                    "dockerImage": docker_image,
                    "containerWorkdir": "/app",
                    "sourceDir": str(ws),
                    "verifierDir": str(ver_dir),
                    "verifierCommand": shlex.join(["bash", "/verifier/verify_polyglot_cpp.sh", "/verifier"]),
                    "prompt": (
                        f"Polyglot C++17 engineering task (`{c['slug']}`): Read `INSTRUCTIONS.md` and the starter "
                        f"headers/sources ({', '.join(c['sol_rels'])}) in `/app`, implement the complete C++17 solution "
                        "matching the required namespace/API and edge cases, and test via a scratch `/tmp` driver."
                    ),
                    "tags": ["polyglot", "cpp", "c++17", "g++", "coding", "software-engineering"],
                    "packages": ["build-c-cpp"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": c["sg"], "canonical_key": c["canon"], "source": "polyglot_cpp"})
            sub_counts["exercism_cpp"] += 1

    # --- Sub-source 2: THUDM/humaneval-x C++17 (fill remaining quota)
    need_hx = quota - len(tasks)
    if need_hx > 0:
        hx_path = hf_tmp / "humanevalx_cpp.jsonl"
        if not hx_path.is_file():
            _download_file(
                "https://huggingface.co/datasets/THUDM/humaneval-x/resolve/main/data/cpp/data/humaneval.jsonl",
                hx_path,
            )
        raw_rows = [json.loads(ln) for ln in hx_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        rng.shuffle(raw_rows)
        hx_cands: list[dict[str, Any]] = []
        probe_limit = min(len(raw_rows), max(need_hx * 2, need_hx + 25))
        for row in raw_rows:
            if len(hx_cands) >= probe_limit:
                break
            oid = str(row.get("task_id") or "").strip()
            num = oid.split("/")[-1]
            decl = str(row.get("declaration") or "")
            prompt_txt = str(row.get("prompt") or "").strip()
            canon_sol = str(row.get("canonical_solution") or "")
            test_cpp = str(row.get("test") or "").strip()
            ex_test = str(row.get("example_test") or "").strip()
            if not oid or not decl or not canon_sol or not test_cpp:
                skipped["hx_malformed"] += 1
                continue
            if "boost/" in decl.lower() or "boost/" in canon_sol.lower() or "openssl/" in decl.lower():
                skipped["hx_external_cpp_lib"] += 1
                continue
            tid = f"se_poly_cpp_hx_{num}"
            sg = f"polyglot-humanevalx:cpp:{num}"
            canon_key = f"humanevalx:cpp:{oid}"
            if is_polyglot_excluded(excl, slug=f"humanevalx_cpp_{num}", lang="cpp", task_id=tid, source_group=sg, prompt_text=prompt_txt):
                skipped["hx_excluded"] += 1
                continue
            if seen.is_seen(tid, sg, canon_key, oid):
                skipped["hx_seen"] += 1
                continue
            stub = _build_humanevalx_cpp_stub(decl)
            gold = decl + canon_sol
            hx_cands.append(
                {
                    "oid": oid,
                    "num": num,
                    "tid": tid,
                    "sg": sg,
                    "canon_key": canon_key,
                    "prompt": prompt_txt,
                    "decl": decl,
                    "example_test": ex_test,
                    "stub": stub,
                    "gold": gold,
                    "test": test_cpp,
                }
            )

        passed_oids = _batch_verify_humanevalx_cpp_in_docker(hx_cands, verify_hx_cpp_sh, docker_image, hf_tmp)
        for c in hx_cands:
            if len(tasks) >= quota:
                break
            if c["oid"] not in passed_oids:
                skipped["hx_docker_verify_failed"] += 1
                continue
            tid = c["tid"]
            ws = ws_root / tid
            if ws.exists():
                shutil.rmtree(ws)
            ws.mkdir(parents=True, exist_ok=True)
            (ws / "solution.cpp").write_text(c["stub"], encoding="utf-8")
            (ws / "INSTRUCTIONS.md").write_text(
                f"# C++17 Algorithmic Engineering Task ({c['oid']})\n\n"
                f"## Specification\n\n```cpp\n{c['prompt']}\n```\n\n"
                + (f"## Example Checks\n\n```cpp\n{c['example_test']}\n```\n\n" if c["example_test"] else "")
                + "## Output Contract\n\n"
                + "Implement the complete C++17 function in `/app/solution.cpp` keeping the exact function name, parameter types, and return type.\n"
                + "Do NOT define `main()` inside `/app/solution.cpp`; verify via a scratch driver in `/tmp` compiled with `g++ -std=c++17`.\n",
                encoding="utf-8",
            )
            broad._git_init_workspace(ws, f"init polyglot cpp humanevalx {tid}")

            ver_dir = oracle_dir / tid
            if ver_dir.exists():
                shutil.rmtree(ver_dir)
            ver_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(verify_hx_cpp_sh, ver_dir / "verify_humanevalx_cpp.sh")
            (ver_dir / "test_main.cpp").write_text(c["test"] + "\n", encoding="utf-8")

            tasks.append(
                {
                    "id": tid,
                    "domain": "software-engineering",
                    "taskFamily": "polyglot_cpp:humanevalx",
                    "sourceGroup": c["sg"],
                    "split": "train",
                    "difficulty": "medium",
                    "sandbox": "docker",
                    "dockerImage": docker_image,
                    "containerWorkdir": "/app",
                    "sourceDir": str(ws),
                    "verifierDir": str(ver_dir),
                    "verifierCommand": shlex.join(["bash", "/verifier/verify_humanevalx_cpp.sh", "/verifier/test_main.cpp", "/app/solution.cpp"]),
                    "prompt": (
                        f"Polyglot C++17 coding task ({c['oid']}): Read `INSTRUCTIONS.md`, implement the exact requested "
                        "C++17 function and edge cases in `/app/solution.cpp` (without defining `main()`), and test via `/tmp` with `g++ -std=c++17`."
                    ),
                    "tags": ["polyglot", "cpp", "c++17", "g++", "coding", "software-engineering"],
                    "packages": ["build-c-cpp"],
                }
            )
            ledger_entries.append({"task_id": tid, "source_group": c["sg"], "canonical_key": c["canon_key"], "source": "polyglot_cpp"})
            sub_counts["humanevalx_cpp"] += 1

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_subsource": dict(sub_counts),
        "skipped": dict(skipped),
    }


# --------------------------------------------------------------------------- Adapter 3: Synthetic Long-Context Aggregation (16k-48k tokens, non-OOLONG)


_SYNTH_SCENARIOS: dict[str, dict[str, Any]] = {
    "service_telemetry": {
        "title": "Cloud Service Incident & Telemetry Log",
        "id_prefix": "INC",
        "entity_field": "Service",
        "entities": [
            "auth-gateway", "billing-ledger", "checkout-api", "search-ranker",
            "inventory-sync", "media-transcoder", "notify-dispatcher", "report-builder",
            "fraud-scorer", "session-router",
        ],
        "region_field": "Region",
        "regions": ["us-east", "us-west", "eu-central", "ap-south", "ap-northeast"],
        "status_field": "Severity",
        "statuses": ["SEV1", "SEV2", "SEV3", "SEV4", "CANCELLED"],
        "active_statuses": ["SEV1", "SEV2", "SEV3"],
        "metric_field": "CostUSD",
        "metric_is_decimal": True,
        "actor_field": "Owner",
        "actors": [
            "e_chen", "m_patel", "r_kovacs", "s_okafor", "d_silva", "a_lindqvist",
            "k_tanaka", "l_morales", "n_dubois", "t_haddad", "j_novak", "p_brennan",
        ],
        "tag_field": "Category",
        "tags": ["timeout", "oom-kill", "schema-drift", "tls-handshake", "queue-lag", "cache-stampede"],
        "summary_templates": [
            "Worker pool experienced {tag} on shard-{shard}; retry budget {pct}% consumed across {replicas} pods after deploy rev-{rev}.",
            "Automated alert detected {tag} affecting {entity} in {region}; p99 latency spiked to {lat}ms during batch window #{shard}.",
            "Canary monitor flagged {tag} during failover drill in {region}; mitigation ticket routed to {actor} with checksum {chk}.",
        ],
    },
    "support_tickets": {
        "title": "Enterprise Support Ticket Ledger",
        "id_prefix": "TKT",
        "entity_field": "Tenant",
        "entities": [
            "acorn-health", "cobalt-freight", "granite-bank", "helios-energy",
            "kestrel-retail", "lumen-bio", "meridian-rail", "northstar-insure",
            "solstice-grid", "veridian-labs",
        ],
        "region_field": "Queue",
        "regions": ["tier1-core", "tier2-api", "tier2-billing", "tier3-infra", "sec-compliance"],
        "status_field": "Status",
        "statuses": ["RESOLVED", "ESCALATED", "OPEN", "PENDING", "DUPLICATE"],
        "active_statuses": ["RESOLVED", "ESCALATED", "OPEN"],
        "metric_field": "ResolutionMin",
        "metric_is_decimal": False,
        "actor_field": "Agent",
        "actors": [
            "h_sato", "v_popov", "c_mendez", "b_keller", "g_ferreira", "f_almansoor",
            "y_kim", "o_adebayo", "w_jensen", "z_petrov", "i_rossi", "q_zhang",
        ],
        "tag_field": "Priority",
        "tags": ["P0-blocker", "P1-urgent", "P2-normal", "P3-low", "audit-hold", "sla-breach"],
        "summary_templates": [
            "Customer reported {tag} issue on workspace shard-{shard}; diagnostic bundle ({pct}% logs attached) reviewed by {actor} under case rev-{rev}.",
            "Escalation check for {entity} in queue {region}: observed {lat}ms webhook delay across {replicas} endpoints with trace {chk}.",
            "Follow-up verification logged for {entity} ({tag}); SLA timer updated after callback in {region} by {actor}.",
        ],
    },
    "transaction_ledger": {
        "title": "Supply-Chain & Settlement Transaction Ledger",
        "id_prefix": "TXN",
        "entity_field": "Vendor",
        "entities": [
            "apex-optics", "boreal-steel", "crest-polymers", "delta-sensors",
            "equinox-chips", "fjord-cables", "harbor-valves", "ion-batteries",
            "mesa-actuators", "summit-fasteners",
        ],
        "region_field": "Warehouse",
        "regions": ["wh-chicago", "wh-rotterdam", "wh-singapore", "wh-dallas", "wh-osaka"],
        "status_field": "Status",
        "statuses": ["SETTLED", "IN_TRANSIT", "FLAGGED", "BACKORDERED", "VOID"],
        "active_statuses": ["SETTLED", "IN_TRANSIT", "FLAGGED"],
        "metric_field": "TotalUSD",
        "metric_is_decimal": True,
        "actor_field": "Auditor",
        "actors": [
            "a_gomez", "b_choi", "c_ibrahim", "d_keller", "e_wagner", "f_diallo",
            "g_nakamura", "h_andersson", "j_kowalski", "k_singh", "m_moreau", "r_santos",
        ],
        "tag_field": "Category",
        "tags": ["cold-chain", "hazmat-cert", "customs-hold", "express-air", "bulk-pallet", "return-rma"],
        "summary_templates": [
            "Manifest lot-{shard} from {entity} cleared {tag} inspection at {region}; {replicas} crates verified ({pct}% fill) under batch rev-{rev}.",
            "Customs reconciliation for {tag} shipment into {region}: weight delta {lat}g logged by {actor} with seal hash {chk}.",
            "Invoice settlement line for {entity} ({tag}) processed at {region}; pallet scan confirmed by {actor}.",
        ],
    },
    "deployment_audit": {
        "title": "CI/CD Build & Deployment Audit Trail",
        "id_prefix": "DEP",
        "entity_field": "Repo",
        "entities": [
            "core-runtime", "edge-proxy", "data-ingestor", "ml-feature-store",
            "ledger-worker", "web-console", "mobile-sdk", "policy-engine",
            "metrics-collector", "scheduler-daemon",
        ],
        "region_field": "Cluster",
        "regions": ["prod-us1", "prod-eu1", "prod-ap1", "staging-us", "canary-eu"],
        "status_field": "Outcome",
        "statuses": ["SUCCESS", "FAILED", "ROLLED_BACK", "TIMED_OUT", "SKIPPED"],
        "active_statuses": ["SUCCESS", "FAILED", "ROLLED_BACK"],
        "metric_field": "DurationSec",
        "metric_is_decimal": False,
        "actor_field": "Author",
        "actors": [
            "u_verma", "s_bergman", "n_castillo", "p_fischer", "l_mensah", "k_watanabe",
            "d_bennett", "m_khoury", "r_cho", "t_szabo", "a_dupont", "v_nair",
        ],
        "tag_field": "Trigger",
        "tags": ["merge-main", "hotfix-tag", "nightly-cron", "rollback-auto", "config-sync", "sec-patch"],
        "summary_templates": [
            "Pipeline trigger {tag} deployed {entity} to {region} across {replicas} nodes; artifact shard-{shard} ({pct}% cache hit, rev-{rev}).",
            "Health probe post-{tag} in {region} recorded {lat}ms startup for {entity}; signed off by {actor} with digest {chk}.",
            "Release audit entry for {entity} via {tag} on {region}; rollout verified by {actor} at shard-{shard}.",
        ],
    },
}

_SYNTH_QUERY_TYPES: tuple[str, ...] = (
    "filtered_count",
    "filtered_sum",
    "group_argmax",
    "group_argmin",
    "month_peak",
    "needle_correlate",
)

_TOKEN_BUCKETS: tuple[int, ...] = (16000, 24000, 32000, 40000, 48000)


def generate_synth_long_context_case(
    *,
    scenario: str,
    query_type: str,
    target_tokens: int,
    rng: random.Random,
) -> dict[str, Any]:
    """Deterministically generate one 16k-48k token synthetic long-context aggregation task & exact oracle."""
    spec = _SYNTH_SCENARIOS[scenario]
    target_chars = int(target_tokens * 4)
    months = [f"2025-{m:02d}" for m in range(1, 13)]

    records: list[dict[str, Any]] = []
    lines: list[str] = [
        f"# {spec['title']}",
        (
            f"# Schema: RecordID | Date | {spec['entity_field']} | {spec['region_field']} | "
            f"{spec['status_field']} | {spec['tag_field']} | {spec['metric_field']} | {spec['actor_field']} | Notes"
        ),
        "",
    ]
    total_chars = sum(len(x) + 1 for x in lines)

    # Skew weights slightly so argmax/argmin/month_peak naturally spread out; we still enforce strict unique winners below.
    ent_list = list(spec["entities"])
    reg_list = list(spec["regions"])
    stat_list = list(spec["statuses"])
    tag_list = list(spec["tags"])
    actor_list = list(spec["actors"])

    # For needle_correlate, reserve ONE unique actor who satisfies the rare cross-region high-priority condition!
    needle_actor = rng.choice(actor_list) if query_type == "needle_correlate" else None
    needle_regions = rng.sample(reg_list, k=2) if query_type == "needle_correlate" else []
    needle_status = spec["active_statuses"][1]  # e.g., SEV2 / ESCALATED / IN_TRANSIT / FAILED
    needle_tag = rng.choice(tag_list)
    non_needle_actors = [a for a in actor_list if a != needle_actor]

    idx = 0
    while total_chars < target_chars:
        idx += 1
        rec_id = f"{spec['id_prefix']}-{idx:05d}"
        month = rng.choice(months)
        day = rng.randint(1, 28)
        date_str = f"{month}-{day:02d}"
        entity = rng.choice(ent_list)
        region = rng.choice(reg_list)
        status = rng.choice(stat_list)
        tag = rng.choice(tag_list)
        actor = rng.choice(non_needle_actors if needle_actor else actor_list)
        if spec["metric_is_decimal"]:
            metric_val: int | float = round(rng.randint(1500, 98500) / 100.0, 2)
            metric_str = f"{metric_val:.2f}"
        else:
            metric_val = rng.randint(5, 480)
            metric_str = str(metric_val)

        # In needle_correlate mode, ensure NO non-needle actor ever gets BOTH needle_regions with (needle_status, needle_tag).
        if query_type == "needle_correlate" and status == needle_status and tag == needle_tag and region in needle_regions:
            # Deterministic partition across non-needle actors (never use salted built-in hash()).
            a_idx = actor_list.index(actor)
            if a_idx % 2 == 0 and region == needle_regions[1]:
                region = needle_regions[0]
            elif a_idx % 2 != 0 and region == needle_regions[0]:
                region = needle_regions[1]

        tmpl = rng.choice(spec["summary_templates"])
        notes = tmpl.format(
            tag=tag,
            entity=entity,
            region=region,
            actor=actor,
            shard=f"{rng.randint(10, 99)}",
            pct=rng.randint(12, 99),
            replicas=rng.randint(2, 16),
            rev=f"{rng.randint(1000, 9999)}",
            lat=rng.randint(45, 2900),
            chk=f"{rng.randint(0x100000, 0xFFFFFF):06x}",
        )
        line = (
            f"Record {idx:05d} | RecordID: {rec_id} | Date: {date_str} | "
            f"{spec['entity_field']}: {entity} | {spec['region_field']}: {region} | "
            f"{spec['status_field']}: {status} | {spec['tag_field']}: {tag} | "
            f"{spec['metric_field']}: {metric_str} | {spec['actor_field']}: {actor} | Notes: {notes}"
        )
        rec = {
            "idx": idx,
            "record_id": rec_id,
            "date": date_str,
            "month": month,
            "entity": entity,
            "region": region,
            "status": status,
            "tag": tag,
            "metric": metric_val,
            "actor": actor,
            "notes": notes,
        }
        records.append(rec)
        lines.append(line)
        total_chars += len(line) + 1

    # Inject deterministic needles for `needle_correlate` scattered at distinct positions in the log.
    if query_type == "needle_correlate" and needle_actor is not None:
        n_recs = len(records)
        inject_positions = sorted(rng.sample(range(max(5, n_recs // 10), max(10, n_recs - 5)), k=2))
        for pos_i, reg_target in zip(inject_positions, needle_regions):
            old = records[pos_i]
            new_rec = dict(old)
            new_rec["actor"] = needle_actor
            new_rec["region"] = reg_target
            new_rec["status"] = needle_status
            new_rec["tag"] = needle_tag
            metric_str = f"{new_rec['metric']:.2f}" if spec["metric_is_decimal"] else str(new_rec["metric"])
            notes = (
                f"Cross-region escalation confirmed for {new_rec['entity']} ({needle_tag}) in {reg_target}; "
                f"assigned to {needle_actor} with checksum {rng.randint(0x100000, 0xFFFFFF):06x}."
            )
            new_rec["notes"] = notes
            records[pos_i] = new_rec
            lines[pos_i + 3] = (
                f"Record {new_rec['idx']:05d} | RecordID: {new_rec['record_id']} | Date: {new_rec['date']} | "
                f"{spec['entity_field']}: {new_rec['entity']} | {spec['region_field']}: {new_rec['region']} | "
                f"{spec['status_field']}: {new_rec['status']} | {spec['tag_field']}: {new_rec['tag']} | "
                f"{spec['metric_field']}: {metric_str} | {spec['actor_field']}: {new_rec['actor']} | Notes: {notes}"
            )

    excluded_status = spec["statuses"][-1]  # CANCELLED / DUPLICATE / VOID / SKIPPED

    # Compute exact deterministic question & ground-truth oracle from `records`!
    if query_type == "filtered_count":
        f_reg = rng.choice(reg_list)
        f_statuses = sorted(rng.sample(spec["active_statuses"], k=2))
        f_month_lo, f_month_hi = sorted(rng.sample(months, k=2))
        matched = [
            r for r in records
            if r["region"] == f_reg
            and r["status"] in f_statuses
            and f_month_lo <= r["month"] <= f_month_hi
        ]
        answer_type = "integer"
        expected: Any = len(matched)
        question = (
            f"Across ALL {len(records)} records in `context.txt`, count how many records satisfy ALL of the following:\n"
            f"1. `{spec['region_field']}` is `{f_reg}`\n"
            f"2. `{spec['status_field']}` is one of `{', '.join(f_statuses)}`\n"
            f"3. `Date` falls between `{f_month_lo}-01` and `{f_month_hi}-31` (inclusive)\n\n"
            "Write ONLY the exact integer count to `answer.txt` (one line, no extra text)."
        )

    elif query_type == "filtered_sum":
        f_reg = rng.choice(reg_list)
        f_tag = rng.choice(tag_list)
        matched = [
            r for r in records
            if r["region"] == f_reg
            and r["tag"] == f_tag
            and r["status"] != excluded_status
        ]
        if spec["metric_is_decimal"]:
            total_cents = sum(int(round(float(r["metric"]) * 100)) for r in matched)
            expected = round(total_cents / 100.0, 2)
            answer_type = "decimal"
            fmt_hint = "exact numeric total rounded to 2 decimal places (e.g. `12345.67`, no currency symbol or extra text)"
        else:
            expected = sum(int(r["metric"]) for r in matched)
            answer_type = "integer"
            fmt_hint = "exact integer total (no units or extra text)"
        question = (
            f"Across ALL {len(records)} records in `context.txt`, compute the exact sum of `{spec['metric_field']}` "
            "for every record that satisfies ALL of the following:\n"
            f"1. `{spec['region_field']}` is `{f_reg}`\n"
            f"2. `{spec['tag_field']}` is `{f_tag}`\n"
            f"3. `{spec['status_field']}` is NOT `{excluded_status}`\n\n"
            f"Write ONLY the {fmt_hint} to `answer.txt`."
        )

    elif query_type in ("group_argmax", "group_argmin"):
        f_status = rng.choice(spec["active_statuses"])
        counts = Counter(r["entity"] for r in records if r["status"] == f_status)
        # Enforce strict unique winner (margin >= 2) by adjusting up to 3 neutral records if tied!
        ranked = counts.most_common()
        if query_type == "group_argmax":
            winner = ranked[0][0]
            if len(ranked) > 1 and ranked[0][1] - ranked[1][1] < 2:
                boost = 2 - (ranked[0][1] - ranked[1][1])
                for pos_i, r in enumerate(records):
                    if boost <= 0:
                        break
                    if r["status"] == excluded_status and r["entity"] != winner:
                        r["entity"] = winner
                        r["status"] = f_status
                        m_str = f"{r['metric']:.2f}" if spec["metric_is_decimal"] else str(r["metric"])
                        lines[pos_i + 3] = (
                            f"Record {r['idx']:05d} | RecordID: {r['record_id']} | Date: {r['date']} | "
                            f"{spec['entity_field']}: {r['entity']} | {spec['region_field']}: {r['region']} | "
                            f"{spec['status_field']}: {r['status']} | {spec['tag_field']}: {r['tag']} | "
                            f"{spec['metric_field']}: {m_str} | {spec['actor_field']}: {r['actor']} | Notes: {r['notes']}"
                        )
                        boost -= 1
                counts = Counter(r["entity"] for r in records if r["status"] == f_status)
                ranked = counts.most_common()
            expected = ranked[0][0]
            ext_word = "highest"
        else:
            # Strict unique minimum among entities with count >= 1
            nonzero = sorted([(cnt, ent) for ent, cnt in counts.items() if cnt >= 1])
            loser_cnt, loser = nonzero[0]
            if len(nonzero) > 1 and nonzero[1][0] - loser_cnt < 2:
                # Boost all other non-loser entities that are within 1 of `loser_cnt` using neutral excluded records
                for pos_i, r in enumerate(records):
                    if r["status"] != excluded_status:
                        continue
                    need_ents = [ent for cnt, ent in nonzero[1:] if cnt < loser_cnt + 2]
                    if not need_ents:
                        break
                    target_ent = need_ents[0]
                    r["entity"] = target_ent
                    r["status"] = f_status
                    m_str = f"{r['metric']:.2f}" if spec["metric_is_decimal"] else str(r["metric"])
                    lines[pos_i + 3] = (
                        f"Record {r['idx']:05d} | RecordID: {r['record_id']} | Date: {r['date']} | "
                        f"{spec['entity_field']}: {r['entity']} | {spec['region_field']}: {r['region']} | "
                        f"{spec['status_field']}: {r['status']} | {spec['tag_field']}: {r['tag']} | "
                        f"{spec['metric_field']}: {m_str} | {spec['actor_field']}: {r['actor']} | Notes: {r['notes']}"
                    )
                    counts[target_ent] += 1
                    nonzero = sorted([(c, e) for e, c in counts.items() if c >= 1])
                counts = Counter(r["entity"] for r in records if r["status"] == f_status)
                nonzero = sorted([(c, e) for e, c in counts.items() if c >= 1])
            assert len(nonzero) == 1 or nonzero[1][0] > nonzero[0][0], f"Ambiguous argmin tie: {nonzero[:3]}"
            expected = nonzero[0][1]
            ext_word = "lowest (non-zero)"

        answer_type = "exact_string"
        question = (
            f"Across ALL {len(records)} records in `context.txt`, filter to records where `{spec['status_field']}` "
            f"is `{f_status}` and group by `{spec['entity_field']}`.\n\n"
            f"Which `{spec['entity_field']}` has the **{ext_word}** number of matching records?\n\n"
            f"Write ONLY the exact `{spec['entity_field']}` name to `answer.txt` (single line, no extra text)."
        )

    elif query_type == "month_peak":
        f_statuses = sorted(rng.sample(spec["active_statuses"], k=2))
        m_counts = Counter(r["month"] for r in records if r["status"] in f_statuses)
        ranked = m_counts.most_common()
        top_month = ranked[0][0]
        if len(ranked) > 1 and ranked[0][1] - ranked[1][1] < 2:
            boost = 2 - (ranked[0][1] - ranked[1][1])
            for pos_i, r in enumerate(records):
                if boost <= 0:
                    break
                if r["status"] == excluded_status and r["month"] != top_month:
                    r["month"] = top_month
                    r["date"] = f"{top_month}-{r['date'].split('-')[2]}"
                    r["status"] = f_statuses[0]
                    m_str = f"{r['metric']:.2f}" if spec["metric_is_decimal"] else str(r["metric"])
                    lines[pos_i + 3] = (
                        f"Record {r['idx']:05d} | RecordID: {r['record_id']} | Date: {r['date']} | "
                        f"{spec['entity_field']}: {r['entity']} | {spec['region_field']}: {r['region']} | "
                        f"{spec['status_field']}: {r['status']} | {spec['tag_field']}: {r['tag']} | "
                        f"{spec['metric_field']}: {m_str} | {spec['actor_field']}: {r['actor']} | Notes: {r['notes']}"
                    )
                    boost -= 1
            m_counts = Counter(r["month"] for r in records if r["status"] in f_statuses)
            ranked = m_counts.most_common()
        expected = ranked[0][0]
        answer_type = "exact_string"
        question = (
            f"Across ALL {len(records)} records in `context.txt`, filter to records where `{spec['status_field']}` "
            f"is one of `{', '.join(f_statuses)}` and group by calendar month (`YYYY-MM`).\n\n"
            "Which month (`YYYY-MM`) had the **highest** number of matching records?\n\n"
            "Write ONLY the exact `YYYY-MM` month string to `answer.txt` (single line, no extra text)."
        )

    else:  # needle_correlate
        # Verify strictly unique actor satisfies both needle_regions under (needle_status, needle_tag)
        by_actor_regs: dict[str, set[str]] = defaultdict(set)
        for r in records:
            if r["status"] == needle_status and r["tag"] == needle_tag and r["region"] in needle_regions:
                by_actor_regs[r["actor"]].add(r["region"])
        qualifying = sorted(a for a, regs in by_actor_regs.items() if set(needle_regions).issubset(regs))
        assert qualifying == [needle_actor], f"Expected unique needle actor {needle_actor}, got {qualifying}"
        expected = needle_actor
        answer_type = "exact_string"
        question = (
            f"Across ALL {len(records)} records in `context.txt`, find the unique `{spec['actor_field']}` who appears in "
            f"BOTH `{spec['region_field']} = {needle_regions[0]}` AND `{spec['region_field']} = {needle_regions[1]}` "
            f"on records where `{spec['status_field']} = {needle_status}` and `{spec['tag_field']} = {needle_tag}`.\n\n"
            f"Write ONLY the exact `{spec['actor_field']}` identifier to `answer.txt` (single line, no extra text)."
        )

    context_text = "\n".join(lines) + "\n"
    est_tokens = len(context_text) // 4
    return {
        "scenario": scenario,
        "query_type": query_type,
        "num_records": len(records),
        "est_tokens": est_tokens,
        "context_text": context_text,
        "question_md": (
            f"# Long-Context Structured Aggregation ({spec['title']})\n\n"
            f"- Records: `{len(records)}`\n"
            f"- Estimated context length: `~{est_tokens} tokens`\n"
            f"- Aggregation type: `{query_type}`\n\n"
            f"## Question\n\n{question}\n\n"
            "## Method & Output Contract\n\n"
            "Do NOT eyeball or truncate `context.txt`.\n"
            "Inspect all records programmatically (for example using `chunkRecords` / `parsePipeRecords` / `batchRecords` "
            "or a short script over `context.txt`), double-check edge filters, and write **ONLY** the single-line exact "
            "final value to `answer.txt` (no prose, no markdown fences, no extra lines).\n"
        ),
        "answer_type": answer_type,
        "expected": expected,
    }


def stream_synth_long_context(
    *,
    quota: int,
    ws_root: Path,
    oracle_dir: Path,
    verify_lc_py: Path,
    excl: Any,
    seen: Any,
    rng: random.Random,
    batch_tag: str = "v14",
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Generate fresh, strictly non-OOLONG 16k-48k token synthetic long-context aggregation tasks."""
    if quota <= 0:
        return [], [], {"available": False, "emitted": 0}

    scenarios = sorted(_SYNTH_SCENARIOS.keys())
    tasks: list[dict[str, Any]] = []
    ledger_entries: list[dict[str, Any]] = []
    by_scenario = Counter()
    by_qtype = Counter()
    token_buckets = Counter()

    attempt = 0
    while len(tasks) < quota and attempt < quota * 4:
        scenario = scenarios[attempt % len(scenarios)]
        qtype = _SYNTH_QUERY_TYPES[attempt % len(_SYNTH_QUERY_TYPES)]
        target_tokens = _TOKEN_BUCKETS[attempt % len(_TOKEN_BUCKETS)]
        attempt += 1

        case_seed = rng.randrange(1, 2**63 - 1)
        case_rng = random.Random(case_seed)
        case = generate_synth_long_context_case(
            scenario=scenario,
            query_type=qtype,
            target_tokens=target_tokens,
            rng=case_rng,
        )
        # Guarantee zero OOLONG wording anywhere in generated task
        assert "oolong" not in case["question_md"].lower(), "Unexpected OOLONG string in synthetic long-context task!"

        digest = hashlib.sha1(f"{batch_tag}:{scenario}:{qtype}:{case_seed}".encode()).hexdigest()[:10]
        tid = f"ko_syn_lc_{digest}"
        sg = f"synth-long-context:{scenario}:{qtype}:{digest}"
        if excl.match(tid, sg) or seen.is_seen(tid, sg):
            continue

        ws = ws_root / tid
        if ws.exists():
            shutil.rmtree(ws)
        ws.mkdir(parents=True, exist_ok=True)
        (ws / "context.txt").write_text(case["context_text"], encoding="utf-8")
        (ws / "question.md").write_text(case["question_md"], encoding="utf-8")
        (ws / "answer.txt").write_text("TODO\n", encoding="utf-8")
        broad._git_init_workspace(ws, f"init synth long context {tid}")

        oracle_file = oracle_dir / f"{tid}.json"
        _save_json(
            oracle_file,
            {
                "id": tid,
                "scenario": scenario,
                "query_type": qtype,
                "answer_type": case["answer_type"],
                "expected": case["expected"],
                "num_records": case["num_records"],
                "est_tokens": case["est_tokens"],
            },
        )
        tasks.append(
            {
                "id": tid,
                "domain": "knowledge-operations",
                "taskFamily": f"synth_long_context:{scenario}:{qtype}",
                "sourceGroup": sg,
                "split": "train",
                "difficulty": "hard",
                "sandbox": "git",
                "sourceDir": str(ws),
                "verifierCommand": shlex.join([sys.executable, str(verify_lc_py), str(oracle_file), "answer.txt"]),
                "prompt": (
                    f"Long-context structured aggregation ({scenario}, ~{case['est_tokens']} tokens, {qtype}): "
                    "Read `question.md` and programmatically inspect/chunk ALL records in `context.txt` "
                    "(using `chunkRecords`/`batchRecords` or a short deterministic script). Write ONLY the exact "
                    "single-line final value to `answer.txt` with no extra prose."
                ),
                "tags": ["long-context", "aggregation", "rlm", "knowledge-operations", scenario, qtype],
                "packages": ["long-context-aggregation", "answer-writer"],
            }
        )
        ledger_entries.append({"task_id": tid, "source_group": sg, "canonical_key": sg, "source": "synth_long_context"})
        by_scenario[scenario] += 1
        by_qtype[qtype] += 1
        token_buckets[str(target_tokens)] += 1

    return tasks, ledger_entries, {
        "available": True,
        "emitted": len(tasks),
        "by_scenario": dict(by_scenario),
        "by_query_type": dict(by_qtype),
        "by_token_bucket": dict(token_buckets),
    }
