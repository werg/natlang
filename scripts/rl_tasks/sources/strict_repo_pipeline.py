"""Real-repository 2-stage sequential compressed-state chaining & multi-rule impact triage tasks.

100% real MIT / Apache-2.0 / BSD / ISC / PSF open-source Python packages already installed in the
local environment — ZERO procedural generation, ZERO synthetic codebases, ZERO held-out leaks
(reusing license validation, held-package exclusion, and AST mutation helpers from
`scripts/rl_tasks/sources/real_repo_tracing.py`).

Two modes closing Gaps 2 & 3 on real open-source codebases:
1. `strict_repo_2stage_chain`: True 2-stage sequential compressed-state chaining across isolated
   modules of a real open-source package!
   - `stage1_inspect_definition` can read ONLY Module A (`mod_a_repo.read()`) and returns ONLY the
     opaque handle `{ module_id: "mod-a", inspected: true }` wrapped in `Neuralese<DefinitionState>`
     (ZERO symbol names, line numbers, or code leaked in visible fields).
   - `stage2_trace_impact` receives `Neuralese<DefinitionState>` and can read ONLY Modules B..E
     (`downstream_repo.read(mod_id)` — CANNOT read Module A!) and returns ONLY
     `{ checked_modules: string[] }` wrapped in `Neuralese<ImpactState>` (ZERO matched module names
     leaked in visible fields).
   - Blind parent (`chain_repo_impact.nl` + blind `readout: decision` helpers) receives ONLY
     `Neuralese<ImpactState>` (CANNOT read ANY source files!) and outputs the exact verified AST
     result `{ repo_id, target_kind, matched_modules }`.

2. `strict_repo_impact_triage`: Deterministic multi-rule codebase impact triage over a real symbol
   across 4–6 real files in an open-source package, combining 4 verifiable Python AST facts
   (exported visibility via `__all__` / public name, cross-file caller/importer modules, attribute
   or global state mutations, exception raising/handling) into an exact structured decision
   `{ repo_id, symbol_module, risk_tier, requires_migration, affected_modules }` where
   `risk_tier` is one of `"breaking_public_api" | "stateful_internal" | "shared_helper" | "leaf_local"`.
   Emitted in BOTH direct multi-file tool mode (`direct`) AND strict blind-parent fan-in mode
   (`strict_handle`, `codebase` scoped exclusively to `triage_symbol_impact/inspect_module.nl`).
"""
from __future__ import annotations

import argparse
import ast
import builtins
import collections
from collections.abc import Mapping, Sequence
import json
from pathlib import Path, PurePosixPath
import random
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from scripts.rl_tasks.common import jsonl_write, make_case, text_digest  # noqa: E402
from scripts.rl_tasks.sources import real_repo_tracing as rrt  # noqa: E402

SOURCE = 'strict_repo_pipeline'

MODES: tuple[str, ...] = (
    'strict_repo_2stage_chain',
    'strict_repo_impact_triage',
)
TRIAGE_VARIANTS: tuple[str, ...] = ('direct', 'strict_handle')
RISK_TIERS: tuple[str, ...] = (
    'breaking_public_api',
    'stateful_internal',
    'shared_helper',
    'leaf_local',
)
TARGET_KINDS: tuple[str, ...] = ('function', 'class')

PYTHON_BUILTINS: frozenset[str] = frozenset(dir(builtins))

# Context-window hygiene: keep individual real modules readable without modifying source text.
MAX_SINGLE_MODULE_BYTES = 24_000
MAX_SLICE_TOTAL_BYTES = 64_000
MIN_SINGLE_MODULE_BYTES = 60

# Mode 1 types
TARGET_KIND_T = '"function" | "class"'
MATCH_VERDICT_T = '"match" | "no_match"'
STRICT_DEFINITION_STATE_T = '{ module_id: string; inspected: boolean }'
STRUCTURED_DEFINITION_STATE_T = (
    '{ module_id: string; inspected: boolean; target_symbol: string; target_kind: TargetKind }'
)
STRICT_IMPACT_STATE_T = '{ checked_modules: string[] }'
STRUCTURED_IMPACT_STATE_T = (
    '{ checked_modules: string[]; target_kind: TargetKind; matched_modules: string[] }'
)
CHAIN_RESULT_T = '{ repo_id: string; target_kind: TargetKind; matched_modules: string[] }'

# Mode 2 types
RISK_TIER_T = '"breaking_public_api" | "stateful_internal" | "shared_helper" | "leaf_local"'
MIGRATION_VERDICT_T = '"yes" | "no"'
AFFECTED_VERDICT_T = '"affected" | "unaffected"'
STRICT_TRIAGE_NOTE_T = '{ module_id: string }'
STRUCTURED_TRIAGE_NOTE_T = (
    '{ module_id: string; path: string; defines_symbol: boolean; is_public_api: boolean; '
    'mutates_state: boolean; uses_exceptions: boolean; references_symbol: boolean }'
)
TRIAGE_RESULT_T = (
    '{ repo_id: string; symbol_module: string; risk_tier: RiskTier; '
    'requires_migration: boolean; affected_modules: string[] }'
)

MOD_A_SERVICE_TEMPLATE = r'''const REPO_ID: string = __REPO_ID__;
const MODULE_A: { module_id: string; path: string; content: string } = __MODULE_A__;

/** Read the exact source code and repo-relative path of isolated Module A (`mod-a`). */
export function read(): { module_id: string; path: string; content: string } {
  return { module_id: MODULE_A.module_id, path: MODULE_A.path, content: MODULE_A.content };
}
'''

DOWNSTREAM_SERVICE_TEMPLATE = r'''const REPO_ID: string = __REPO_ID__;
const MODULES: Record<string, { path: string; content: string }> = __MODULES__;

/** List the isolated downstream module identifiers (Modules B..E) visible to stage 2. */
export function list(): string[] {
  return Object.keys(MODULES).sort();
}

/** Read the exact source code and repo-relative path of one downstream module by mod_id. */
export function read(mod_id: string): { module_id: string; path: string; content: string } {
  if (!Object.prototype.hasOwnProperty.call(MODULES, mod_id)) {
    throw new Error(`Unknown downstream module ${mod_id} in ${REPO_ID}`);
  }
  const mod = MODULES[mod_id];
  return { module_id: mod_id, path: mod.path, content: mod.content };
}
'''

TRIAGE_RULES_TEXT = (
    'Deterministic 4-rule AST impact triage policy for target_symbol (defined in symbol_module):\n'
    'Fact 1 (`is_public_api`): If symbol_module defines a literal top-level `__all__` list/tuple/set, '
    'true iff target_symbol is listed in `__all__`; otherwise true iff target_symbol does NOT start with `_`.\n'
    'Fact 2 (`affected_modules` & `cross_file_callers`): Sorted list of OTHER modules in this codebase slice '
    '(strictly excluding symbol_module) whose Python code calls target_symbol (`S(...)` or `obj.S(...)`), '
    'subclasses target_symbol (`class ... (..., S, ...)`), or imports target_symbol from this package '
    '(`from ... import S`). Let `cross_file_callers = affected_modules.length`.\n'
    'Fact 3 (`mutates_state`): True iff target_symbol\'s own definition body (or any method directly on it '
    'if it is a class) mutates an attribute (assignment, augmented assignment, annotated assignment with value, '
    'subscript write on an attribute, `del` of an attribute, or a mutating collection call such as '
    '`.append`/`.extend`/`.insert`/`.pop`/`.remove`/`.clear`/`.update`/`.setdefault`/`.add`/`.discard`/`.sort`/`.reverse` '
    'on an attribute) OR writes a variable declared `global`.\n'
    'Fact 4 (`uses_exceptions`): True iff target_symbol\'s definition body contains any `raise` or `try` statement.\n\n'
    'Decision table (first matching tier wins):\n'
    '1. `risk_tier = "breaking_public_api"` if `is_public_api` is true AND (`cross_file_callers >= 2` OR '
    '(`cross_file_callers >= 1` AND (`mutates_state` OR `uses_exceptions`))).\n'
    '2. Else `risk_tier = "stateful_internal"` if `mutates_state` is true.\n'
    '3. Else `risk_tier = "shared_helper"` if `cross_file_callers >= 1`.\n'
    '4. Else `risk_tier = "leaf_local"`.\n'
    'Migration flag: `requires_migration = true` iff `risk_tier === "breaking_public_api"` OR '
    '(`risk_tier === "stateful_internal"` AND (`cross_file_callers >= 1` OR `uses_exceptions`)); else `false`.'
)


# ------------------------------------------------------------------ AST extraction & triage oracle

def evaluate_impact_triage(
    *,
    is_public_api: bool,
    cross_file_callers: int,
    mutates_state: bool,
    uses_exceptions: bool,
) -> tuple[str, bool]:
    """Deterministic 4-rule AST impact triage mapping -> `(risk_tier, requires_migration)`."""
    if is_public_api and (
        cross_file_callers >= 2
        or (cross_file_callers >= 1 and (mutates_state or uses_exceptions))
    ):
        risk_tier = 'breaking_public_api'
    elif mutates_state:
        risk_tier = 'stateful_internal'
    elif cross_file_callers >= 1:
        risk_tier = 'shared_helper'
    else:
        risk_tier = 'leaf_local'

    requires_migration = (
        risk_tier == 'breaking_public_api'
        or (risk_tier == 'stateful_internal' and (cross_file_callers >= 1 or uses_exceptions))
    )
    return risk_tier, requires_migration


def _string_literal_seq(node: ast.AST | None) -> list[str] | None:
    if not isinstance(node, (ast.List, ast.Tuple, ast.Set)):
        return None
    out: list[str] = []
    for elt in node.elts:
        if not (isinstance(elt, ast.Constant) and isinstance(elt.value, str)):
            return None
        out.append(elt.value)
    return out


def _extract_module_all(tree: ast.Module) -> tuple[set[str] | None, bool]:
    """Return `(literal___all___names_or_None, is_dynamic___all__)` for top-level `__all__`."""
    all_names: set[str] | None = None
    dynamic = False
    for stmt in tree.body:
        if isinstance(stmt, ast.Assign):
            if any(isinstance(t, ast.Name) and t.id == '__all__' for t in stmt.targets):
                vals = _string_literal_seq(stmt.value)
                if vals is None:
                    dynamic = True
                else:
                    all_names = set(vals)
                    dynamic = False
        elif isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name) and stmt.target.id == '__all__':
            if stmt.value is not None:
                vals = _string_literal_seq(stmt.value)
                if vals is None:
                    dynamic = True
                else:
                    all_names = set(vals)
                    dynamic = False
        elif isinstance(stmt, ast.AugAssign) and isinstance(stmt.target, ast.Name) and stmt.target.id == '__all__':
            vals = _string_literal_seq(stmt.value)
            if vals is None or all_names is None:
                dynamic = True
            else:
                all_names.update(vals)
        elif isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call):
            fn = stmt.value.func
            if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name) and fn.value.id == '__all__':
                if fn.attr == 'extend' and len(stmt.value.args) == 1:
                    vals = _string_literal_seq(stmt.value.args[0])
                    if vals is None or all_names is None:
                        dynamic = True
                    else:
                        all_names.update(vals)
                elif fn.attr == 'append' and len(stmt.value.args) == 1:
                    arg = stmt.value.args[0]
                    if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and all_names is not None:
                        all_names.add(arg.value)
                    else:
                        dynamic = True
                else:
                    dynamic = True
    return (None if dynamic else all_names), dynamic


def _scan_symbol_facts(node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef) -> tuple[bool, bool]:
    """Inspect a top-level function or class AST for `(mutates_state, uses_exceptions)`."""
    mut_attrs: set[str] = set()
    written_names: set[str] = set()
    global_decls: set[str] = set()
    uses_exceptions = False
    try_star = getattr(ast, 'TryStar', None)

    for stmt in node.body:
        for sub in ast.walk(stmt):
            if isinstance(sub, (ast.Raise, ast.Try)) or (try_star is not None and isinstance(sub, try_star)):
                uses_exceptions = True
            elif isinstance(sub, ast.Global):
                global_decls.update(sub.names)
            elif isinstance(sub, ast.Assign):
                for target in sub.targets:
                    rrt._extract_written_attrs(target, mut_attrs, written_names)
            elif isinstance(sub, ast.AugAssign):
                rrt._extract_written_attrs(sub.target, mut_attrs, written_names)
            elif isinstance(sub, ast.AnnAssign) and sub.value is not None:
                rrt._extract_written_attrs(sub.target, mut_attrs, written_names)
            elif isinstance(sub, ast.Delete):
                for target in sub.targets:
                    rrt._extract_written_attrs(target, mut_attrs, written_names)
            elif isinstance(sub, ast.Call):
                if isinstance(sub.func, ast.Attribute) and sub.func.attr in rrt.PY_MUTATING_METHODS:
                    if isinstance(sub.func.value, ast.Attribute):
                        mut_attrs.add(sub.func.value.attr)
                    elif isinstance(sub.func.value, ast.Name):
                        written_names.add(sub.func.value.id)

    mutates_state = bool(mut_attrs or (global_decls & written_names))
    return mutates_state, uses_exceptions


def _resolve_import_from_module(
    node: ast.ImportFrom,
    parent_pkg: str,
) -> str:
    base = node.module or ''
    if node.level:
        parts = parent_pkg.split('.')
        keep = max(0, len(parts) - node.level + 1)
        prefix = parts[:keep]
        base = '.'.join(p for p in [*prefix, *([node.module] if node.module else [])] if p)
    return base


def analyze_pipeline_repo(files: Mapping[str, str], package_name: str) -> dict[str, Any]:
    """Analyze a Python repository slice via `ast` for top-level symbols, facts, and cross-file references."""
    module_to_path: dict[str, str] = {}
    path_to_module: dict[str, str] = {}
    for rel_path in sorted(files):
        if not rel_path.endswith('.py'):
            continue
        posix = PurePosixPath(rel_path)
        parts = list(posix.with_suffix('').parts)
        if parts and parts[-1] == '__init__':
            parts = parts[:-1]
        full_mod = '.'.join([package_name, *parts]) if parts else package_name
        short_mod = '.'.join(parts) if parts else package_name
        module_to_path[full_mod] = rel_path
        if short_mod not in module_to_path:
            module_to_path[short_mod] = rel_path
        path_to_module[rel_path] = full_mod

    top_defs_by_path: dict[str, list[dict[str, Any]]] = {}
    file_refs: dict[str, dict[str, Any]] = {}
    all_sym_occurrences: dict[str, list[str]] = collections.defaultdict(list)

    for rel_path in sorted(path_to_module):
        text = files[rel_path]
        try:
            tree = ast.parse(text)
        except (SyntaxError, ValueError):
            continue
        all_names, all_dynamic = _extract_module_all(tree)
        mod_name = path_to_module[rel_path]
        parent_pkg = mod_name if rel_path.endswith('__init__.py') else mod_name.rsplit('.', 1)[0]

        defs_here: list[dict[str, Any]] = []
        ordinal = 0
        for stmt in tree.body:
            if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                ordinal += 1
                kind = 'class' if isinstance(stmt, ast.ClassDef) else 'function'
                mutates_state, uses_exceptions = _scan_symbol_facts(stmt)
                is_public_api = (
                    (stmt.name in all_names)
                    if all_names is not None
                    else (not stmt.name.startswith('_'))
                )
                defs_here.append({
                    'name': stmt.name,
                    'path': rel_path,
                    'kind': kind,
                    'ordinal': ordinal,
                    'is_public_api': is_public_api,
                    'all_dynamic': all_dynamic,
                    'mutates_state': mutates_state,
                    'uses_exceptions': uses_exceptions,
                })
                all_sym_occurrences[stmt.name].append(rel_path)
        top_defs_by_path[rel_path] = defs_here

        calls: set[str] = set()
        bases: set[str] = set()
        imported_pkg_syms: set[str] = set()
        imported_from_path: dict[str, set[str]] = collections.defaultdict(set)

        for sub in ast.walk(tree):
            if isinstance(sub, ast.Call):
                if isinstance(sub.func, ast.Name):
                    calls.add(sub.func.id)
                elif isinstance(sub.func, ast.Attribute):
                    calls.add(sub.func.attr)
            elif isinstance(sub, ast.ClassDef):
                for base in sub.bases:
                    if isinstance(base, ast.Name):
                        bases.add(base.id)
                    elif isinstance(base, ast.Attribute):
                        bases.add(base.attr)
            elif isinstance(sub, ast.ImportFrom):
                resolved_base = _resolve_import_from_module(sub, parent_pkg)
                target_path = module_to_path.get(resolved_base)
                is_pkg_import = (
                    sub.level > 0
                    or resolved_base == package_name
                    or resolved_base.startswith(package_name + '.')
                    or target_path is not None
                )
                for alias in sub.names:
                    if alias.name == '*':
                        continue
                    if target_path and target_path != rel_path:
                        imported_from_path[target_path].add(alias.name)
                    if is_pkg_import:
                        imported_pkg_syms.add(alias.name)

        file_refs[rel_path] = {
            'calls': calls,
            'bases': bases,
            'imported_pkg_syms': imported_pkg_syms,
            'imported_from_path': {k: set(v) for k, v in imported_from_path.items()},
        }

    return {
        'package_name': package_name,
        'top_defs_by_path': top_defs_by_path,
        'file_refs': file_refs,
        'sym_occurrences': dict(all_sym_occurrences),
    }


def _module_references_symbol(
    refs: Mapping[str, Any],
    symbol: str,
    def_path: str,
) -> bool:
    """Return True iff module AST calls, subclasses, or package-imports `symbol`."""
    return (
        symbol in refs['calls']
        or symbol in refs['bases']
        or symbol in refs['imported_pkg_syms']
        or symbol in refs['imported_from_path'].get(def_path, ())
    )


def _eligible_module_paths(files: Mapping[str, str], parsed_paths: Sequence[str]) -> list[str]:
    out: list[str] = []
    for path in sorted(parsed_paths):
        raw = files.get(path, '')
        size = len(raw.encode('utf-8'))
        if MIN_SINGLE_MODULE_BYTES <= size <= MAX_SINGLE_MODULE_BYTES:
            out.append(path)
    return out


def mine_pipeline_candidates(
    files: Mapping[str, str],
    package_name: str,
    *,
    rng: random.Random,
) -> dict[str, list[dict[str, Any]]]:
    """Mine real multi-file candidates for Mode 1 (`strict_repo_2stage_chain`) and Mode 2 (`strict_repo_impact_triage`)."""
    analysis = analyze_pipeline_repo(files, package_name)
    top_defs_by_path = analysis['top_defs_by_path']
    file_refs = analysis['file_refs']
    sym_occurrences = analysis['sym_occurrences']

    eligible_paths = _eligible_module_paths(files, list(file_refs.keys()))
    eligible_set = set(eligible_paths)
    if len(eligible_paths) < 4:
        return {'strict_repo_2stage_chain': [], 'strict_repo_impact_triage': []}

    chain_candidates: list[dict[str, Any]] = []
    triage_candidates: list[dict[str, Any]] = []

    for def_path in eligible_paths:
        for info in top_defs_by_path.get(def_path, ()):
            sym = info['name']
            if (
                len(sym) <= 3
                or sym in PYTHON_BUILTINS
                or sym.startswith('__')
                or len(sym_occurrences.get(sym, ())) != 1
            ):
                continue

            other_paths = [p for p in eligible_paths if p != def_path]
            matching = [p for p in other_paths if _module_references_symbol(file_refs[p], sym, def_path)]
            non_matching = [p for p in other_paths if p not in set(matching)]

            # Mode 1: needs Module A + 3..5 downstream modules with >=1 match and >=1 distractor.
            if (
                info['ordinal'] <= 8
                and len(matching) >= 1
                and len(non_matching) >= 1
                and len(other_paths) >= 3
            ):
                chain_candidates.append({
                    'symbol': sym,
                    'def_path': def_path,
                    'target_kind': info['kind'],
                    'target_ordinal': info['ordinal'],
                    'matching_paths': matching,
                    'non_matching_paths': non_matching,
                })

            # Mode 2: deterministic 4-rule impact triage across 4..6 real files (skip dynamic `__all__`).
            if not info['all_dynamic'] and len(other_paths) >= 3:
                triage_candidates.append({
                    'symbol': sym,
                    'def_path': def_path,
                    'target_kind': info['kind'],
                    'is_public_api': info['is_public_api'],
                    'mutates_state': info['mutates_state'],
                    'uses_exceptions': info['uses_exceptions'],
                    'matching_paths': matching,
                    'non_matching_paths': non_matching,
                })

    rng.shuffle(chain_candidates)
    rng.shuffle(triage_candidates)
    return {
        'strict_repo_2stage_chain': chain_candidates,
        'strict_repo_impact_triage': triage_candidates,
    }


# ------------------------------------------------------------------ service & program builders

def _build_mod_a_service(repo_id: str, rel_path: str, content: str) -> str:
    payload = {'module_id': 'mod-a', 'path': rel_path, 'content': content}
    return (
        MOD_A_SERVICE_TEMPLATE
        .replace('__REPO_ID__', json.dumps(repo_id))
        .replace('__MODULE_A__', json.dumps(payload, ensure_ascii=False))
    )


def _build_downstream_service(repo_id: str, slot_modules: Sequence[tuple[str, str, str]]) -> str:
    mod_map = {slot_id: {'path': rel_path, 'content': content} for slot_id, rel_path, content in slot_modules}
    return (
        DOWNSTREAM_SERVICE_TEMPLATE
        .replace('__REPO_ID__', json.dumps(repo_id))
        .replace('__MODULES__', json.dumps(mod_map, ensure_ascii=False))
    )


def build_2stage_chain_program_files(
    *,
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build the 5-file strict 2-stage sequential Neuralese chaining program (`chain_repo_impact`)."""
    rrt._validate_bottleneck_mode(bottleneck_mode)
    strict = bottleneck_mode == 'strict_handle'
    def_state_t = STRICT_DEFINITION_STATE_T if strict else STRUCTURED_DEFINITION_STATE_T
    impact_state_t = STRICT_IMPACT_STATE_T if strict else STRUCTURED_IMPACT_STATE_T

    shared_types = {
        'TargetKind': TARGET_KIND_T,
        'DefinitionState': def_state_t,
        'ImpactState': impact_state_t,
        'ChainImpactResult': CHAIN_RESULT_T,
    }

    root_nl = rrt._nl_file_with_header(
        args={
            'repo_id': 'string',
            'target_ordinal': 'number',
            'downstream_module_ids': 'string[]',
        },
        returns='ChainImpactResult',
        types=shared_types,
        body=(
            'Run a strict 2-stage sequential cross-module impact trace across isolated modules of a real Python repo.\n\n'
            'You are a BLIND parent: you do NOT have access to `mod_a_repo` or `downstream_repo`.\n'
            'Orchestrate the 2-stage compressed-state pipeline in one eval:\n'
            '1. Stage 1 (Module A only): `const def_state = await stage1_inspect_definition(target_ordinal);`.\n'
            '2. Stage 2 (Modules B..E only, consuming `def_state`): '
            '`const impact_state = await stage2_trace_impact(def_state, downstream_module_ids);`.\n'
            '3. Blind readout of target kind: `const target_kind = (await decide(decide_target_kind, impact_state)).value;`.\n'
            '4. Blind per-module match readout over `impact_state`:\n'
            '   `const checks = await Promise.all(downstream_module_ids.map(async id => [id, (await decide(judge_impact_match, id, impact_state)).value] as const));`\n'
            '5. Collect `const matched_modules = checks.filter(([, v]) => v === "match").map(([id]) => id).sort();`.\n'
            '6. Return `{ repo_id, target_kind, matched_modules }`.'
        ),
    )

    if strict:
        stage1_body = (
            'Take two turns:\n'
            '1. First eval (with `finish: false`): read and print Module A via `console.log(await mod_a_repo.read());`.\n'
            '2. Second turn: locate the `target_ordinal`-th (1-based, in source order) top-level `def`, `async def`, or `class` '
            'definition in Module A, encode its exact symbol name, whether it is a `"function"` or `"class"`, '
            'and its key exposed methods/attributes into your private `Neuralese<DefinitionState>`, and call `return_result` '
            '(`status: "success"`) with ONLY the strict opaque handle `{ module_id: "mod-a", inspected: true }` (no symbol names, line numbers, or code in visible fields).'
        )
        stage2_body = (
            'Using the private `Neuralese<DefinitionState>` already carried in your prompt context from Stage 1, '
            'take two turns:\n'
            '1. First eval (with `finish: false`): read and print every downstream module in one call:\n'
            '   `for (const id of downstream_module_ids) { console.log("=== " + id + " ===\\n" + await downstream_repo.read(id)); }`\n'
            '2. Second turn: a downstream module matches the Stage-1 target symbol `S` iff its Python code calls `S` '
            '(`S(...)` or `obj.S(...)`), subclasses `S` (`class ... (..., S, ...)`), or imports `S` from this '
            'package (`from ... import S`). Encode the Stage-1 `target_kind` (`"function"` or `"class"`) and the exact set of matching '
            'downstream `mod_id`s into your private `Neuralese<ImpactState>`, and call `return_result` (`status: "success"`) with ONLY '
            '`{ checked_modules: [...downstream_module_ids].sort() }` (no matched module names in visible fields).'
        )
    else:
        stage1_body = (
            'Inspect ONLY Module A via `await mod_a_repo.read()`, locate the `target_ordinal`-th (1-based) '
            'top-level `def`/`async def`/`class` definition, and return '
            '`{ module_id: "mod-a", inspected: true, target_symbol, target_kind }`.'
        )
        stage2_body = (
            'Read every downstream module in `downstream_module_ids` via `await downstream_repo.read(mod_id)` '
            'and identify which modules call, subclass, or package-import `definition_state.target_symbol`.\n'
            'Return `{ checked_modules, target_kind, matched_modules }`.'
        )

    stage1_nl = rrt._nl_file_with_header(
        args={'target_ordinal': 'number'},
        returns='Neuralese<DefinitionState>',
        types={'TargetKind': TARGET_KIND_T, 'DefinitionState': def_state_t},
        budget={'maxTurns': 4},
        body=stage1_body,
    )

    stage2_nl = rrt._nl_file_with_header(
        args={
            'definition_state': 'Neuralese<DefinitionState>',
            'downstream_module_ids': 'string[]',
        },
        returns='Neuralese<ImpactState>',
        types={
            'TargetKind': TARGET_KIND_T,
            'DefinitionState': def_state_t,
            'ImpactState': impact_state_t,
        },
        budget={'maxTurns': 4},
        body=stage2_body,
    )

    decide_kind_nl = rrt._nl_file_with_header(
        args={'impact_state': 'Neuralese<ImpactState>'},
        returns=TARGET_KIND_T,
        types={'TargetKind': TARGET_KIND_T, 'ImpactState': impact_state_t},
        readout='decision',
        body=(
            'Using ONLY the private `Neuralese<ImpactState>` produced by Stage 2, decide whether the target '
            'symbol inspected in Module A was a `"function"` or a `"class"`.'
        ),
    )

    judge_match_nl = rrt._nl_file_with_header(
        args={
            'candidate_module_id': 'string',
            'impact_state': 'Neuralese<ImpactState>',
        },
        returns=MATCH_VERDICT_T,
        types={'TargetKind': TARGET_KIND_T, 'ImpactState': impact_state_t},
        readout='decision',
        body=(
            'Using ONLY the private `Neuralese<ImpactState>` produced by Stage 2, decide whether '
            '`candidate_module_id` matched the Module-A target symbol ("match") or did not ("no_match").'
        ),
    )

    return {
        'chain_repo_impact.nl': root_nl,
        'chain_repo_impact/stage1_inspect_definition.nl': stage1_nl,
        'chain_repo_impact/stage2_trace_impact.nl': stage2_nl,
        'chain_repo_impact/decide_target_kind.nl': decide_kind_nl,
        'chain_repo_impact/judge_impact_match.nl': judge_match_nl,
    }


def build_triage_fanin_program_files(
    slot_ids: Sequence[str],
    *,
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
) -> dict[str, str]:
    """Build the 6-file blind-parent Neuralese fan-in program for Mode 2 (`strict_repo_impact_triage`)."""
    rrt._validate_bottleneck_mode(bottleneck_mode)
    strict = bottleneck_mode == 'strict_handle'
    note_t = STRICT_TRIAGE_NOTE_T if strict else STRUCTURED_TRIAGE_NOTE_T
    module_slot_t = ' | '.join(json.dumps(s) for s in slot_ids)

    shared_types = {
        'ModuleSlot': module_slot_t,
        'RiskTier': RISK_TIER_T,
        'ModuleTriageNote': note_t,
        'ImpactTriageResult': TRIAGE_RESULT_T,
    }

    root_nl = rrt._nl_file_with_header(
        args={
            'repo_id': 'string',
            'module_ids': 'string[]',
            'target_symbol': 'string',
        },
        returns='ImpactTriageResult',
        types=shared_types,
        body=(
            'Perform deterministic multi-rule impact triage for `target_symbol` across the isolated modules '
            'in `module_ids`.\n\n'
            'You are a BLIND parent: you do NOT have access to raw source code (`codebase` is scoped exclusively '
            'to `inspect_module`). Orchestrate the fan-in in one eval:\n'
            '1. Inspect every isolated module in parallel:\n'
            '   `const notes = await Promise.all(module_ids.map(id => inspect_module(id, target_symbol)));`\n'
            '2. Locate the defining module:\n'
            '   `const symbol_module = (await decide(locate_symbol_module, target_symbol, notes)).value;`\n'
            '3. Classify the 4-rule AST risk tier:\n'
            '   `const risk_tier = (await decide(classify_risk_tier, target_symbol, notes)).value;`\n'
            '4. Decide migration requirement:\n'
            '   `const requires_migration = (await decide(decide_migration, target_symbol, risk_tier, notes)).value === "yes";`\n'
            '5. Identify every affected module (strictly excluding `symbol_module`):\n'
            '   `const checks = await Promise.all(module_ids.map(async id => [id, (await decide(judge_affected_module, id, target_symbol, notes)).value] as const));`\n'
            '   `const affected_modules = checks.filter(([, v]) => v === "affected").map(([id]) => id).sort();`\n'
            '6. Return `{ repo_id, symbol_module, risk_tier, requires_migration, affected_modules }`.'
        ),
    )

    if strict:
        inspect_body = (
            'Take two turns:\n'
            '1. First eval (with `finish: false`): read this isolated Python module and print a compact view '
            'around `target_symbol` (all matching lines plus top-level definitions and imports) via:\n'
            '   `const mod = await codebase.read_module({ module_id }); '
            'const lines = mod.content.split("\\n"); '
            'const hits = lines.map((l, i) => `${i + 1}: ${l}`).filter(l => l.includes(target_symbol) || /^\\s*(def |async def |class |import |from |__all__|global |raise |except )/.test(l.split(": ", 2)[1] || "")); '
            'console.log(JSON.stringify({ path: mod.path, total_lines: lines.length, excerpt: hits.slice(0, 120) }));`\n'
            '2. Second turn: encode into your private `Neuralese<ModuleTriageNote>` whether this module:\n'
            '- defines `target_symbol` at top level (and if so, its `__all__`/public API visibility, whether its '
            'body mutates attributes or `global` state, and whether its body raises or handles exceptions),\n'
            '- or references `target_symbol` via call, class inheritance, or package import.\n'
            'Call `return_result` (`status: "success"`) with ONLY the strict opaque handle `{ module_id }`.'
        )
    else:
        inspect_body = (
            'Inspect one isolated Python module via `await codebase.read_module({ module_id })` for `target_symbol` '
            'in one `eval` call and return its structured AST triage summary `{ module_id, path, defines_symbol, '
            'is_public_api, mutates_state, uses_exceptions, references_symbol }`.'
        )

    inspect_nl = rrt._nl_file_with_header(
        args={'module_id': 'string', 'target_symbol': 'string'},
        returns='Neuralese<ModuleTriageNote>',
        types={'ModuleTriageNote': note_t},
        budget={'maxTurns': 4},
        body=inspect_body,
    )

    locate_nl = rrt._nl_file_with_header(
        args={'target_symbol': 'string', 'notes': 'Neuralese<ModuleTriageNote>[]'},
        returns='ModuleSlot',
        types={'ModuleSlot': module_slot_t, 'ModuleTriageNote': note_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<ModuleTriageNote>` handles in `notes`, select the exact `module_id` '
            'that defines `target_symbol` at top level.'
        ),
    )

    classify_nl = rrt._nl_file_with_header(
        args={'target_symbol': 'string', 'notes': 'Neuralese<ModuleTriageNote>[]'},
        returns='RiskTier',
        types={'RiskTier': RISK_TIER_T, 'ModuleTriageNote': note_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<ModuleTriageNote>` handles in `notes`, synthesize the 4 AST facts across '
            'the defining module and all other modules and choose the exact `RiskTier`:\n\n' + TRIAGE_RULES_TEXT
        ),
    )

    migration_nl = rrt._nl_file_with_header(
        args={
            'target_symbol': 'string',
            'risk_tier': 'RiskTier',
            'notes': 'Neuralese<ModuleTriageNote>[]',
        },
        returns=MIGRATION_VERDICT_T,
        types={'RiskTier': RISK_TIER_T, 'ModuleTriageNote': note_t},
        readout='decision',
        body=(
            'Using ONLY `risk_tier` and the `Neuralese<ModuleTriageNote>` handles in `notes`, decide whether '
            'changing `target_symbol` requires migration ("yes") or not ("no"):\n'
            '- Return "yes" iff `risk_tier === "breaking_public_api"` OR '
            '(`risk_tier === "stateful_internal"` AND (`cross_file_callers >= 1` OR `uses_exceptions` is true)).\n'
            '- Otherwise return "no".'
        ),
    )

    affected_nl = rrt._nl_file_with_header(
        args={
            'candidate_module_id': 'string',
            'target_symbol': 'string',
            'notes': 'Neuralese<ModuleTriageNote>[]',
        },
        returns=AFFECTED_VERDICT_T,
        types={'ModuleTriageNote': note_t},
        readout='decision',
        body=(
            'Using ONLY the `Neuralese<ModuleTriageNote>` handles in `notes`, decide whether '
            '`candidate_module_id` is an affected OTHER module (strictly excluding the defining module of '
            '`target_symbol`) that calls, subclasses, or package-imports `target_symbol` ("affected") or not ("unaffected").'
        ),
    )

    return {
        'triage_symbol_impact.nl': root_nl,
        'triage_symbol_impact/inspect_module.nl': inspect_nl,
        'triage_symbol_impact/locate_symbol_module.nl': locate_nl,
        'triage_symbol_impact/classify_risk_tier.nl': classify_nl,
        'triage_symbol_impact/decide_migration.nl': migration_nl,
        'triage_symbol_impact/judge_affected_module.nl': affected_nl,
    }


# ------------------------------------------------------------------ case builders

def _bounded_select_paths(
    files: Mapping[str, str],
    required_paths: Sequence[str],
    candidate_paths: Sequence[str],
    *,
    target_total: int,
    max_total_bytes: int = MAX_SLICE_TOTAL_BYTES,
) -> list[str]:
    selected: list[str] = []
    total_bytes = 0
    for p in required_paths:
        if p in files and p not in selected:
            selected.append(p)
            total_bytes += len(files[p].encode('utf-8'))
    for p in candidate_paths:
        if len(selected) >= target_total:
            break
        if p in selected or p not in files:
            continue
        size = len(files[p].encode('utf-8'))
        if total_bytes + size > max_total_bytes and len(selected) >= 4:
            continue
        selected.append(p)
        total_bytes += size
    return selected


def build_2stage_chain_case(
    repo_spec: Mapping[str, Any],
    candidate: Mapping[str, Any],
    *,
    rng: random.Random,
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
    split: str | None = None,
) -> dict[str, Any] | None:
    """Build one Mode 1 (`strict_repo_2stage_chain`) case over 1 Module A + 3..5 downstream real modules."""
    rrt._validate_bottleneck_mode(bottleneck_mode)
    files = repo_spec['files']
    def_path = str(candidate['def_path'])
    sym = str(candidate['symbol'])
    target_kind = str(candidate['target_kind'])
    target_ordinal = int(candidate['target_ordinal'])

    matching_pool = list(candidate['matching_paths'])
    non_matching_pool = list(candidate['non_matching_paths'])
    rng.shuffle(matching_pool)
    rng.shuffle(non_matching_pool)

    # Pick 3..6 downstream modules (target 5 when available): 1..3 true matches + >=1 distractor.
    n_downstream = min(6, max(3, min(5, len(matching_pool) + len(non_matching_pool))))
    max_matches = min(len(matching_pool), max(1, n_downstream - 1), 3)
    chosen_matches = matching_pool[:max_matches]
    need_distractors = n_downstream - len(chosen_matches)
    if len(non_matching_pool) < max(1, need_distractors):
        return None
    chosen_distractors = non_matching_pool[:need_distractors]

    downstream_paths = _bounded_select_paths(
        files,
        [def_path, chosen_matches[0], chosen_distractors[0]],
        [*chosen_matches[1:], *chosen_distractors[1:]],
        target_total=1 + n_downstream,
    )
    downstream_paths = [p for p in downstream_paths if p != def_path]
    if not (3 <= len(downstream_paths) <= 5):
        return None
    rng.shuffle(downstream_paths)

    # Re-verify AST oracle strictly over the exact closed slice `{def_path, *downstream_paths}`!
    slice_files = {p: files[p] for p in [def_path, *downstream_paths]}
    slice_analysis = analyze_pipeline_repo(slice_files, repo_spec['name'])
    if len(slice_analysis['sym_occurrences'].get(sym, ())) != 1:
        return None
    def_info = next(
        (d for d in slice_analysis['top_defs_by_path'].get(def_path, ()) if d['name'] == sym),
        None,
    )
    if def_info is None or def_info['ordinal'] != target_ordinal or def_info['kind'] != target_kind:
        return None

    slot_modules = [
        (f'mod-{chr(ord("b") + i)}', p, files[p])
        for i, p in enumerate(downstream_paths)
    ]
    downstream_ids = [slot_id for slot_id, _, _ in slot_modules]
    matched_slots = sorted(
        slot_id
        for slot_id, rel_path, _ in slot_modules
        if _module_references_symbol(slice_analysis['file_refs'][rel_path], sym, def_path)
    )
    unmatched_slots = [s for s in downstream_ids if s not in matched_slots]
    if not matched_slots or not unmatched_slots:
        return None

    repo_id = f'repo-{repo_spec["name"]}-chain-{text_digest(def_path + "|" + sym)[:8]}'
    expected = {
        'repo_id': repo_id,
        'target_kind': target_kind,
        'matched_modules': matched_slots,
    }
    alt_kind = 'function' if target_kind == 'class' else 'class'
    wrong = [
        {**expected, 'target_kind': alt_kind},
        {**expected, 'matched_modules': sorted({*matched_slots, unmatched_slots[0]})},
        {**expected, 'matched_modules': (matched_slots[:-1] if len(matched_slots) > 1 else [unmatched_slots[0]])},
    ]
    aliases = [{
        'matched_modules': matched_slots,
        'target_kind': target_kind,
        'repo_id': repo_id,
    }]

    program_files = build_2stage_chain_program_files(bottleneck_mode=bottleneck_mode)
    root_text = program_files['chain_repo_impact.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'chain_repo_impact.nl'}

    mod_a_service = _build_mod_a_service(repo_id, def_path, files[def_path])
    downstream_service = _build_downstream_service(repo_id, slot_modules)

    smoke_root_code = (
        'const def_state = await stage1_inspect_definition(target_ordinal);\n'
        'const impact_state = await stage2_trace_impact(def_state, downstream_module_ids);\n'
        'const target_kind = (await decide(decide_target_kind, impact_state)).value;\n'
        'const checks = await Promise.all(downstream_module_ids.map(async id => '
        '[id, (await decide(judge_impact_match, id, impact_state)).value] as const));\n'
        'const matched_modules = checks.filter(([, v]) => v === "match").map(([id]) => id).sort();\n'
        'return { repo_id, target_kind, matched_modules };'
    )
    if bottleneck_mode == 'strict_handle':
        stage1_code = (
            'const modA = await mod_a_repo.read();\n'
            'if (typeof modA.content !== "string" || modA.module_id !== "mod-a") throw new Error("missing mod-a");\n'
            'return { module_id: "mod-a", inspected: true };'
        )
        stage2_code = (
            'const mods = await Promise.all(downstream_module_ids.map(id => downstream_repo.read(id)));\n'
            'if (mods.some(m => typeof m.content !== "string")) throw new Error("missing downstream module");\n'
            'return { checked_modules: [...downstream_module_ids].sort() };'
        )
    else:
        stage1_code = (
            'const modA = await mod_a_repo.read();\n'
            'if (typeof modA.content !== "string") throw new Error("missing mod-a");\n'
            f'return {{ module_id: "mod-a", inspected: true, target_symbol: {json.dumps(sym)}, target_kind: {json.dumps(target_kind)} }};'
        )
        stage2_code = (
            'const mods = await Promise.all(downstream_module_ids.map(id => downstream_repo.read(id)));\n'
            'if (mods.some(m => typeof m.content !== "string")) throw new Error("missing downstream module");\n'
            f'return {{ checked_modules: [...downstream_module_ids].sort(), target_kind: {json.dumps(target_kind)}, '
            f'matched_modules: {json.dumps(matched_slots)} }};'
        )

    judge_matches = [
        {
            'match': [f'candidate_module_id: string = "{slot_id}"'],
            'value': 'match' if slot_id in matched_slots else 'no_match',
        }
        for slot_id in downstream_ids
    ]

    smoke_spec = {
        'name': f'strict_repo_2stage_chain_{target_kind}',
        'program': 'chain-repo-impact',
        'depth': 2,
        'producers': ['stage1_inspect_definition', 'stage2_trace_impact'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 5,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'stage1_inspect_definition': {'$turns': [['eval', {'code': stage1_code, 'finish': True}]]},
                'stage2_trace_impact': {'$turns': [['eval', {'code': stage2_code, 'finish': True}]]},
                'decide_target_kind': target_kind,
                'judge_impact_match': {'$match': judge_matches},
            },
        },
    }

    eff_split = split or rrt._repo_split(repo_spec['unit'])
    item_id = f'{repo_spec["name"]}:chain:{def_path}:{sym}'
    episode_budget = max(48, 2 * (6 + len(downstream_ids) * 5))

    case = make_case(
        source=SOURCE,
        family='strict_repo_2stage_chain',
        shape=f'repo-2stage-chain-{target_kind}-d{len(downstream_ids)}',
        upstream=repo_spec['upstream'],
        upstream_id=item_id,
        upstream_split=eff_split,
        unit=repo_spec['unit'],
        groups=list(repo_spec['source_groups']),
        root_name='chain_repo_impact',
        args={
            'repo_id': 'string',
            'target_ordinal': 'number',
            'downstream_module_ids': 'string[]',
        },
        returns='ChainImpactResult',
        instruction='',
        inputs={
            'repo_id': repo_id,
            'target_ordinal': target_ordinal,
            'downstream_module_ids': downstream_ids,
        },
        expected=expected,
        oracle='exact',
        level=3,
        license_=repo_spec['license'],
        services={
            'mod_a_repo': mod_a_service,
            'downstream_repo': downstream_service,
        },
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong,
        aliases=aliases,
        neuralese_room='stage1_inspect_definition -> Neuralese<DefinitionState> -> stage2_trace_impact -> Neuralese<ImpactState> -> blind parent',
        revision=repo_spec['revision'],
        difficulty=f'downstream-{len(downstream_ids)}',
        extra_semantics={
            'service_scopes': {
                'mod_a_repo': ['chain_repo_impact/stage1_inspect_definition.nl'],
                'downstream_repo': ['chain_repo_impact/stage2_trace_impact.nl'],
            },
            'episode_model_calls': episode_budget,
        },
        split=eff_split,
        framing='neuralese-typed',
    )
    case['semantics']['files']['chain_repo_impact.nl'] = root_text
    case['source_groups'] = list(repo_spec['source_groups'])
    case['curriculum']['split_group'] = repo_spec['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['strict_repo_pipeline'] = {
        'mode': 'strict_repo_2stage_chain',
        'repo': repo_spec['name'],
        'language': repo_spec['language'],
        'license': repo_spec['license'],
        'target_symbol': sym,
        'target_kind': target_kind,
        'target_ordinal': target_ordinal,
        'bottleneck_mode': bottleneck_mode,
        'mod_a_path': def_path,
        'downstream_modules': [{'slot_id': s, 'path': p} for s, p, _ in slot_modules],
    }
    return case


def build_impact_triage_case(
    repo_spec: Mapping[str, Any],
    candidate: Mapping[str, Any],
    *,
    rng: random.Random,
    triage_variant: str = 'direct',
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
    split: str | None = None,
) -> dict[str, Any] | None:
    """Build one Mode 2 (`strict_repo_impact_triage`) case in `direct` OR `strict_handle` blind-parent fan-in mode."""
    if triage_variant not in TRIAGE_VARIANTS:
        raise ValueError(f'unknown triage_variant {triage_variant!r}; expected one of {TRIAGE_VARIANTS}')
    rrt._validate_bottleneck_mode(bottleneck_mode)

    files = repo_spec['files']
    def_path = str(candidate['def_path'])
    sym = str(candidate['symbol'])
    matching_pool = list(candidate['matching_paths'])
    non_matching_pool = list(candidate['non_matching_paths'])
    rng.shuffle(matching_pool)
    rng.shuffle(non_matching_pool)

    # Select 4..6 real files (target 5): def_path + up to 3 callers + distractors.
    target_files = min(6, max(4, min(5, 1 + len(matching_pool) + len(non_matching_pool))))
    chosen_matches = matching_pool[:min(3, target_files - 1)]
    required = [def_path, *chosen_matches[:2]]
    rest = [*chosen_matches[2:], *non_matching_pool]
    selected_paths = _bounded_select_paths(files, required, rest, target_total=target_files)
    if not (4 <= len(selected_paths) <= 6) or def_path not in selected_paths:
        return None
    selected_paths.sort()

    # Re-verify ALL 4 AST facts strictly over the exact closed 4..6 file slice!
    slice_files = {p: files[p] for p in selected_paths}
    slice_analysis = analyze_pipeline_repo(slice_files, repo_spec['name'])
    if len(slice_analysis['sym_occurrences'].get(sym, ())) != 1:
        return None
    def_info = next(
        (d for d in slice_analysis['top_defs_by_path'].get(def_path, ()) if d['name'] == sym),
        None,
    )
    if def_info is None or def_info['all_dynamic']:
        return None

    affected_paths = sorted(
        p for p in selected_paths
        if p != def_path and _module_references_symbol(slice_analysis['file_refs'][p], sym, def_path)
    )
    is_public_api = bool(def_info['is_public_api'])
    mutates_state = bool(def_info['mutates_state'])
    uses_exceptions = bool(def_info['uses_exceptions'])
    risk_tier, requires_migration = evaluate_impact_triage(
        is_public_api=is_public_api,
        cross_file_callers=len(affected_paths),
        mutates_state=mutates_state,
        uses_exceptions=uses_exceptions,
    )

    eff_split = split or rrt._repo_split(repo_spec['unit'])
    repo_id = f'repo-{repo_spec["name"]}-triage-{triage_variant}-{text_digest(def_path + "|" + sym)[:8]}'
    alt_tiers = [t for t in RISK_TIERS if t != risk_tier]

    if triage_variant == 'direct':
        unmatched_paths = [p for p in selected_paths if p != def_path and p not in affected_paths]
        other_sym_mod = next(p for p in selected_paths if p != def_path)
        expected = {
            'repo_id': repo_id,
            'symbol_module': def_path,
            'risk_tier': risk_tier,
            'requires_migration': requires_migration,
            'affected_modules': affected_paths,
        }
        wrong_affected = (
            sorted({*affected_paths, unmatched_paths[0]})
            if unmatched_paths
            else affected_paths[:-1]
        )
        wrong = [
            {**expected, 'risk_tier': alt_tiers[0]},
            {**expected, 'requires_migration': not requires_migration},
            {**expected, 'affected_modules': wrong_affected},
            {**expected, 'symbol_module': other_sym_mod},
        ]
        if affected_paths:
            wrong.append({**expected, 'affected_modules': affected_paths[:-1]})
        aliases = [{
            'affected_modules': affected_paths,
            'requires_migration': requires_migration,
            'risk_tier': risk_tier,
            'symbol_module': def_path,
            'repo_id': repo_id,
        }]

        root_types = {
            'RiskTier': RISK_TIER_T,
            'ImpactTriageResult': TRIAGE_RESULT_T,
        }
        root_text = rrt._nl_file_with_header(
            args={'repo_id': 'string', 'target_symbol': 'string'},
            returns='ImpactTriageResult',
            types=root_types,
            body=(
                'Triage the codebase impact of modifying `target_symbol` across the Python files served by `repo` '
                '(`repo.files()`, `repo.search(pattern)`, `repo.definitions(path)`, `repo.readLines(path, start, end)`, `repo.read(path)`).\n\n'
                'Work concisely in 1–2 `eval` calls: start with `repo.search(target_symbol)` to find candidate files, '
                'inspect only the defining symbol with `repo.definitions(path)` / `repo.readLines(path, start, end)`, '
                'and verify cross-file callers/importers before returning.\n\n'
                + TRIAGE_RULES_TEXT
                + '\n\nReturn `{ repo_id, symbol_module, risk_tier, requires_migration, affected_modules }` where '
                '`symbol_module` and each entry in `affected_modules` are exact repo-relative file paths from `repo.files()`.'
            ),
        )
        smoke_spec = {
            'name': f'strict_repo_impact_triage_direct_{risk_tier}',
            'program': 'triage-symbol-impact',
            'depth': 1,
            'producers': [],
            'relay': False,
            'typed_neuralese': False,
            'iterate': False,
            'functions': 1,
            'smoke': {
                'root': [['return_result', {'status': 'success', 'value': expected}]],
                'children': {},
            },
        }
        item_id = f'{repo_spec["name"]}:triage-direct:{def_path}:{sym}'
        case = make_case(
            source=SOURCE,
            family='strict_repo_impact_triage',
            shape=f'repo-triage-direct-{risk_tier.replace("_", "-")}-m{len(selected_paths)}',
            upstream=repo_spec['upstream'],
            upstream_id=item_id,
            upstream_split=eff_split,
            unit=repo_spec['unit'],
            groups=list(repo_spec['source_groups']),
            root_name='triage_symbol_impact',
            args={'repo_id': 'string', 'target_symbol': 'string'},
            returns='ImpactTriageResult',
            instruction='',
            inputs={'repo_id': repo_id, 'target_symbol': sym},
            expected=expected,
            oracle='exact',
            level=2,
            license_=repo_spec['license'],
            services={'repo': rrt._build_repo_service(repo_spec['name'], slice_files)},
            slice_='inline_placement',
            domain='relational',
            reference_root=[['return_result', {'status': 'success', 'value': expected}]],
            wrong=wrong[:5],
            aliases=aliases,
            revision=repo_spec['revision'],
            difficulty=f'files-{len(selected_paths)}',
            extra_semantics={
                'episode_model_calls': max(64, 3 * (4 + len(selected_paths) * 4)),
            },
            split=eff_split,
            framing='plain',
        )
        case['semantics']['files']['triage_symbol_impact.nl'] = root_text
        case['source_groups'] = list(repo_spec['source_groups'])
        case['curriculum']['split_group'] = repo_spec['unit']
        case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
        case['curriculum']['external']['structure'] = smoke_spec
        case['curriculum']['external']['strict_repo_pipeline'] = {
            'mode': 'strict_repo_impact_triage',
            'triage_variant': 'direct',
            'repo': repo_spec['name'],
            'language': repo_spec['language'],
            'license': repo_spec['license'],
            'target_symbol': sym,
            'symbol_module': def_path,
            'risk_tier': risk_tier,
            'requires_migration': requires_migration,
            'ast_facts': {
                'is_public_api': is_public_api,
                'cross_file_callers': len(affected_paths),
                'mutates_state': mutates_state,
                'uses_exceptions': uses_exceptions,
            },
            'served_files': selected_paths,
        }
        return case

    # `strict_handle` blind-parent fan-in mode over opaque module slots `mod-1`..`mod-k`
    shuffled_paths = list(selected_paths)
    rng.shuffle(shuffled_paths)
    slot_modules = [(f'mod-{i + 1}', p, files[p]) for i, p in enumerate(shuffled_paths)]
    path_to_slot = {p: s for s, p, _ in slot_modules}
    module_ids = [s for s, _, _ in slot_modules]
    symbol_slot = path_to_slot[def_path]
    affected_slots = sorted(path_to_slot[p] for p in affected_paths)
    unaffected_other_slots = [s for s in module_ids if s != symbol_slot and s not in affected_slots]
    other_sym_slot = next(s for s in module_ids if s != symbol_slot)

    expected = {
        'repo_id': repo_id,
        'symbol_module': symbol_slot,
        'risk_tier': risk_tier,
        'requires_migration': requires_migration,
        'affected_modules': affected_slots,
    }
    wrong_affected_slots = (
        sorted({*affected_slots, unaffected_other_slots[0]})
        if unaffected_other_slots
        else affected_slots[:-1]
    )
    wrong = [
        {**expected, 'risk_tier': alt_tiers[0]},
        {**expected, 'requires_migration': not requires_migration},
        {**expected, 'affected_modules': wrong_affected_slots},
        {**expected, 'symbol_module': other_sym_slot},
    ]
    if affected_slots:
        wrong.append({**expected, 'affected_modules': affected_slots[:-1]})
    aliases = [{
        'affected_modules': affected_slots,
        'requires_migration': requires_migration,
        'risk_tier': risk_tier,
        'symbol_module': symbol_slot,
        'repo_id': repo_id,
    }]

    program_files = build_triage_fanin_program_files(module_ids, bottleneck_mode=bottleneck_mode)
    root_text = program_files['triage_symbol_impact.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'triage_symbol_impact.nl'}
    codebase_service = rrt._build_blind_codebase_service(repo_id, slot_modules)

    smoke_root_code = (
        'const notes = await Promise.all(module_ids.map(id => inspect_module(id, target_symbol)));\n'
        'const symbol_module = (await decide(locate_symbol_module, target_symbol, notes)).value;\n'
        'const risk_tier = (await decide(classify_risk_tier, target_symbol, notes)).value;\n'
        'const requires_migration = (await decide(decide_migration, target_symbol, risk_tier, notes)).value === "yes";\n'
        'const checks = await Promise.all(module_ids.map(async id => '
        '[id, (await decide(judge_affected_module, id, target_symbol, notes)).value] as const));\n'
        'const affected_modules = checks.filter(([, v]) => v === "affected").map(([id]) => id).sort();\n'
        'return { repo_id, symbol_module, risk_tier, requires_migration, affected_modules };'
    )
    if bottleneck_mode == 'strict_handle':
        inspect_code = (
            'const mod = await codebase.read_module({ module_id });\n'
            'if (typeof mod.content !== "string") throw new Error("missing module");\n'
            'return { module_id };'
        )
    else:
        slot_table = {
            slot_id: {
                'module_id': slot_id,
                'path': rel_path,
                'defines_symbol': slot_id == symbol_slot,
                'is_public_api': is_public_api if slot_id == symbol_slot else False,
                'mutates_state': mutates_state if slot_id == symbol_slot else False,
                'uses_exceptions': uses_exceptions if slot_id == symbol_slot else False,
                'references_symbol': slot_id in affected_slots,
            }
            for slot_id, rel_path, _ in slot_modules
        }
        inspect_code = (
            'const mod = await codebase.read_module({ module_id });\n'
            'if (typeof mod.content !== "string") throw new Error("missing module");\n'
            f'const TABLE: Record<string, {STRUCTURED_TRIAGE_NOTE_T}> = {json.dumps(slot_table, ensure_ascii=False)};\n'
            'return TABLE[module_id];'
        )

    affected_matches = [
        {
            'match': [f'candidate_module_id: string = "{slot_id}"'],
            'value': 'affected' if slot_id in affected_slots else 'unaffected',
        }
        for slot_id in module_ids
    ]

    smoke_spec = {
        'name': f'strict_repo_impact_triage_fanin_{risk_tier}',
        'program': 'triage-symbol-impact',
        'depth': 2,
        'producers': ['inspect_module'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 6,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'inspect_module': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'locate_symbol_module': symbol_slot,
                'classify_risk_tier': risk_tier,
                'decide_migration': 'yes' if requires_migration else 'no',
                'judge_affected_module': {'$match': affected_matches},
            },
        },
    }

    episode_budget = max(64, 3 * (7 + len(module_ids) * 5))
    item_id = f'{repo_spec["name"]}:triage-fanin:{def_path}:{sym}'
    case = make_case(
        source=SOURCE,
        family='strict_repo_impact_triage',
        shape=f'repo-triage-strict-handle-{risk_tier.replace("_", "-")}-m{len(module_ids)}',
        upstream=repo_spec['upstream'],
        upstream_id=item_id,
        upstream_split=eff_split,
        unit=repo_spec['unit'],
        groups=list(repo_spec['source_groups']),
        root_name='triage_symbol_impact',
        args={
            'repo_id': 'string',
            'module_ids': 'string[]',
            'target_symbol': 'string',
        },
        returns='ImpactTriageResult',
        instruction='',
        inputs={
            'repo_id': repo_id,
            'module_ids': module_ids,
            'target_symbol': sym,
        },
        expected=expected,
        oracle='exact',
        level=3,
        license_=repo_spec['license'],
        services={'codebase': codebase_service},
        extra_files=extra_files,
        slice_='nested_scoped',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': expected}]],
        wrong=wrong[:5],
        aliases=aliases,
        neuralese_room='inspect_module -> Neuralese<ModuleTriageNote>[] -> blind multi-rule triage readouts',
        revision=repo_spec['revision'],
        difficulty=f'modules-{len(module_ids)}',
        extra_semantics={
            'service_scopes': {'codebase': ['triage_symbol_impact/inspect_module.nl']},
            'episode_model_calls': episode_budget,
        },
        split=eff_split,
        framing='neuralese-typed',
    )
    case['semantics']['files']['triage_symbol_impact.nl'] = root_text
    case['source_groups'] = list(repo_spec['source_groups'])
    case['curriculum']['split_group'] = repo_spec['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['strict_repo_pipeline'] = {
        'mode': 'strict_repo_impact_triage',
        'triage_variant': 'strict_handle',
        'bottleneck_mode': bottleneck_mode,
        'repo': repo_spec['name'],
        'language': repo_spec['language'],
        'license': repo_spec['license'],
        'target_symbol': sym,
        'symbol_module': symbol_slot,
        'risk_tier': risk_tier,
        'requires_migration': requires_migration,
        'ast_facts': {
            'is_public_api': is_public_api,
            'cross_file_callers': len(affected_slots),
            'mutates_state': mutates_state,
            'uses_exceptions': uses_exceptions,
        },
        'modules': [{'slot_id': s, 'path': p} for s, p, _ in slot_modules],
    }
    return case


# ------------------------------------------------------------------ driver & CLI

def _interleave_by_key(items: Sequence[dict[str, Any]], key_fn, order: Sequence[str]) -> list[dict[str, Any]]:
    buckets = {k: [] for k in order}
    extra: list[dict[str, Any]] = []
    for item in items:
        k = key_fn(item)
        if k in buckets:
            buckets[k].append(item)
        else:
            extra.append(item)
    out: list[dict[str, Any]] = []
    while any(buckets.values()):
        for k in order:
            if buckets[k]:
                out.append(buckets[k].pop(0))
    out.extend(extra)
    return out


def build_cases_for_repos(
    repos: Sequence[Mapping[str, Any]],
    *,
    modes: Sequence[str] = MODES,
    triage_variants: Sequence[str] = TRIAGE_VARIANTS,
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
    per_repo_per_mode: int = 5,
    seed: int = 20261204,
    enforce_held_exclusion: bool = True,
    held_manifest: str | Path | None = None,
    extra_held: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Build verified `natlang.program/2` 2-stage chain & multi-rule impact triage cases across real repos."""
    rrt._validate_bottleneck_mode(bottleneck_mode)
    for mode in modes:
        if mode not in MODES:
            raise ValueError(f'unknown mode {mode!r}; expected one of {MODES}')
    for tv in triage_variants:
        if tv not in TRIAGE_VARIANTS:
            raise ValueError(f'unknown triage_variant {tv!r}; expected one of {TRIAGE_VARIANTS}')

    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for repo_spec in repos:
        if repo_spec.get('language', 'python') != 'python':
            continue
        rng = random.Random(f'{seed}|strict-repo-pipeline|{repo_spec["name"]}')
        mined = mine_pipeline_candidates(repo_spec['files'], repo_spec['name'], rng=rng)

        if 'strict_repo_2stage_chain' in modes:
            chain_ordered = _interleave_by_key(
                mined['strict_repo_2stage_chain'],
                lambda c: c['target_kind'],
                TARGET_KINDS,
            )
            added = 0
            for cand in chain_ordered:
                if added >= per_repo_per_mode:
                    break
                case = build_2stage_chain_case(
                    repo_spec,
                    cand,
                    rng=rng,
                    bottleneck_mode=bottleneck_mode,
                )
                if case is not None and case['id'] not in seen_ids:
                    seen_ids.add(case['id'])
                    out.append(case)
                    added += 1

        if 'strict_repo_impact_triage' in modes and triage_variants:
            # Pre-score candidate risk tiers for balanced stratification across all 4 tiers.
            def _approx_tier(c: Mapping[str, Any]) -> str:
                tier, _ = evaluate_impact_triage(
                    is_public_api=bool(c['is_public_api']),
                    cross_file_callers=min(3, len(c['matching_paths'])),
                    mutates_state=bool(c['mutates_state']),
                    uses_exceptions=bool(c['uses_exceptions']),
                )
                return tier

            triage_ordered = _interleave_by_key(
                mined['strict_repo_impact_triage'],
                _approx_tier,
                RISK_TIERS,
            )
            added = 0
            for cand in triage_ordered:
                if added >= per_repo_per_mode:
                    break
                variant = triage_variants[added % len(triage_variants)]
                case = build_impact_triage_case(
                    repo_spec,
                    cand,
                    rng=rng,
                    triage_variant=variant,
                    bottleneck_mode=bottleneck_mode,
                )
                if case is not None and case['id'] not in seen_ids:
                    seen_ids.add(case['id'])
                    out.append(case)
                    added += 1

    if enforce_held_exclusion:
        out, _ = rrt.filter_held_excluded(out, held_manifest=held_manifest, extra=extra_held, repo=repo)
    return out


def cases(
    *,
    modes: str | Sequence[str] = MODES,
    triage_variants: str | Sequence[str] = TRIAGE_VARIANTS,
    bottleneck_mode: str = rrt.DEFAULT_BOTTLENECK_MODE,
    max_packages: int = 60,
    per_repo_per_mode: int = 5,
    seed: int = 20261204,
) -> list[dict[str, Any]]:
    """Registry entry point (`scripts/rl_tasks/build.py strict-repo-pipeline ...`)."""
    mode_list = tuple(m.strip() for m in modes.split(',') if m.strip()) if isinstance(modes, str) else tuple(modes)
    tv_list = (
        tuple(v.strip() for v in triage_variants.split(',') if v.strip())
        if isinstance(triage_variants, str)
        else tuple(triage_variants)
    )
    repos = rrt.discover_permissive_python_packages(max_packages=int(max_packages))
    return build_cases_for_repos(
        repos,
        modes=mode_list,
        triage_variants=tv_list,
        bottleneck_mode=bottleneck_mode,
        per_repo_per_mode=int(per_repo_per_mode),
        seed=int(seed),
        enforce_held_exclusion=True,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Build real-repo 2-stage sequential Neuralese chaining & multi-rule impact triage RL cases.'
    )
    parser.add_argument('--out', required=True, help='Output directory for raw-cases.jsonl and summary.json')
    parser.add_argument('--modes', default=','.join(MODES), help='Comma-separated modes')
    parser.add_argument(
        '--triage-variants',
        default=','.join(TRIAGE_VARIANTS),
        help='Comma-separated Mode 2 variants (direct,strict_handle)',
    )
    parser.add_argument('--bottleneck-mode', default=rrt.DEFAULT_BOTTLENECK_MODE, choices=rrt.BOTTLENECK_MODES)
    parser.add_argument('--max-packages', type=int, default=60)
    parser.add_argument('--per-repo-per-mode', type=int, default=5)
    parser.add_argument('--seed', type=int, default=20261204)
    args = parser.parse_args(argv)

    built = cases(
        modes=args.modes,
        triage_variants=args.triage_variants,
        bottleneck_mode=args.bottleneck_mode,
        max_packages=args.max_packages,
        per_repo_per_mode=args.per_repo_per_mode,
        seed=args.seed,
    )
    overlap = rrt.verify_zero_held_overlap(built)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_write(out_dir / 'raw-cases.jsonl', built)

    meta = [c['curriculum']['external']['strict_repo_pipeline'] for c in built]
    summary = {
        'source': SOURCE,
        'cases': len(built),
        'by_mode': dict(collections.Counter(m['mode'] for m in meta)),
        'by_triage_variant': dict(
            collections.Counter(m['triage_variant'] for m in meta if 'triage_variant' in m)
        ),
        'by_target_kind': dict(
            collections.Counter(m['target_kind'] for m in meta if 'target_kind' in m)
        ),
        'by_risk_tier': dict(
            collections.Counter(m['risk_tier'] for m in meta if 'risk_tier' in m)
        ),
        'by_requires_migration': dict(
            collections.Counter(str(m['requires_migration']) for m in meta if 'requires_migration' in m)
        ),
        'by_split': dict(collections.Counter(c['split'] for c in built)),
        'by_license': dict(collections.Counter(c['license'] for c in built)),
        'unique_repos': len({m['repo'] for m in meta}),
        'held_exclusion': overlap,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
