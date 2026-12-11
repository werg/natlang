"""Real-repository multi-file AST tracing & strict blind-parent Neuralese fan-in tasks.

Mines exact programmatic oracles using Python `ast` and a structural TypeScript analyzer over
real local MIT/Apache-2.0/BSD open-source repositories (zero synthetic task worlds, zero
procedural generation, strict exclusion of any repository/package appearing in `held-v3`,
`held-v2`, `held-v4`, or `held-v4/reservations.json`):

Four tracing families targeting multi-file codebase reasoning gaps:
1. `cross_file_callers`: functions/methods in files OTHER than the symbol's definition file
   whose own body calls a uniquely-defined symbol.
2. `transitive_leaf_deps`: multi-hop (depth >= 2) transitive leaf dependencies reachable from
   an entry module through intra-repo imports (sink modules with zero outgoing intra-repo imports).
3. `state_mutation_sites`: cross-module state-mutation sites (attribute/subscript writes or
   mutating collection calls on a named attribute across >= 2 files) and direct I/O side-effect
   sites (`file-write`, `subprocess`, `network`, `environment`) across >= 2 files.
4. `strict_neuralese_fanin`: strict blind-parent Neuralese fan-in! Raw source modules live
   behind a read-only `codebase` service scoped exclusively to `trace_codebase/inspect_module.nl`
   via `semantics.service_scopes`. Each isolated per-module worker returns ONLY a strict opaque
   `Neuralese<ModuleSummary>` handle (`{ module_id }` in default `'strict_handle'` mode), and the
   blind parent synthesizes the cross-file answer purely via `readout: decision` calls over
   `Neuralese<ModuleSummary>[]`.
"""
from __future__ import annotations

import argparse
import ast
import collections
from collections.abc import Mapping, Sequence
import importlib.metadata
import json
import os
from pathlib import Path, PurePosixPath
import random
import re
import sys
import sysconfig
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / 'training' / 'neuralese'
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.paths import resolve, resolve_str  # noqa: E402
from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, pick, text_digest, validate_nl_type_expr  # noqa: E402

SOURCE = 'real_repo_tracing'

FAMILIES: tuple[str, ...] = (
    'cross_file_callers',
    'transitive_leaf_deps',
    'state_mutation_sites',
    'strict_neuralese_fanin',
)
BOTTLENECK_MODES: tuple[str, ...] = ('strict_handle', 'structured')
DEFAULT_BOTTLENECK_MODE = 'strict_handle'

SKIP_DIRS: frozenset[str] = frozenset({
    'tests', 'test', 'testing', '__pycache__', '_vendor', 'vendor',
    'node_modules', 'dist', 'build', '.git', '.venv', 'benchmarks', 'examples',
})

PERMISSIVE_LICENSE_PATTERNS: tuple[tuple[str, str], ...] = (
    ('Apache-2.0', r'(?i)\bapache(?:\s+software)?\s*(?:license\s*)?(?:v?2(?:\.0)?)?\b'),
    ('MIT', r'(?i)\bmit(?:\s+license)?\b'),
    ('BSD-3-Clause', r'(?i)\bbsd[- ]?3\b|new\s+bsd|3-clause\s+bsd'),
    ('BSD-2-Clause', r'(?i)\bbsd[- ]?2\b|simplified\s+bsd|2-clause\s+bsd'),
    ('BSD', r'(?i)\bbsd(?:\s+license)?\b'),
    ('ISC', r'(?i)\bisc(?:\s+license)?\b'),
    ('PSF-2.0', r'(?i)\bpsf|python\s+software\s+foundation\b'),
    ('MPL-2.0', r'(?i)\bmpl[- ]?2\.0\b|mozilla\s+public\s+license\s+2\.0'),
)

PY_MUTATING_METHODS: frozenset[str] = frozenset({
    'append', 'extend', 'insert', 'pop', 'remove', 'clear', 'update',
    'setdefault', 'add', 'discard', 'sort', 'reverse',
})

EXTERNAL_RECEIVERS: frozenset[str] = frozenset({
    'os', 'sys', 'torch', 'json', 're', 'pathlib', 'dict', 'list', 'set', 'str',
    'logging', 'asyncio', 'threading', 'subprocess', 'shutil', 'collections',
    'itertools', 'functools', 'typing', 'np', 'numpy', 'pd', 'pandas',
})

AMBIGUOUS_BUILTIN_METHOD_NAMES: frozenset[str] = frozenset({
    'device', 'remove', 'clear', 'save', 'load', 'open', 'close', 'read', 'write',
    'get', 'set', 'update', 'pop', 'add', 'copy', 'items', 'keys', 'values',
    'format', 'split', 'join', 'strip', 'replace', 'start', 'stop', 'run', 'wait',
    'send', 'recv',
})

TS_MUTATING_METHODS: frozenset[str] = frozenset({
    'push', 'pop', 'shift', 'unshift', 'splice', 'set', 'delete', 'clear', 'add',
})

PY_EFFECTS: dict[str, dict[str, Any]] = {
    'file-write': {
        'calls': {
            'os.remove', 'os.unlink', 'os.rename', 'os.replace', 'os.rmdir', 'os.removedirs',
            'os.makedirs', 'os.mkdir', 'shutil.rmtree', 'shutil.move', 'shutil.copy',
            'shutil.copy2', 'shutil.copyfile', 'shutil.copytree', 'os.truncate', 'os.chmod',
        },
        'methods': {'write_text', 'write_bytes', 'unlink', 'mkdir', 'rmdir', 'touch'},
        'open_write': True,
        'text': 'writes, creates, moves, or deletes files or directories on disk',
    },
    'subprocess': {
        'calls': {
            'subprocess.run', 'subprocess.Popen', 'subprocess.call', 'subprocess.check_call',
            'subprocess.check_output', 'os.system', 'os.popen', 'os.execv', 'os.execvp',
        },
        'methods': set(),
        'open_write': False,
        'text': 'spawns a subprocess or executes a shell command',
    },
    'network': {
        'calls': {
            'socket.socket', 'socket.create_connection', 'urllib.request.urlopen', 'urlopen',
            'http.client.HTTPConnection', 'http.client.HTTPSConnection',
            'requests.get', 'requests.post', 'requests.request', 'httpx.get', 'httpx.post',
        },
        'methods': set(),
        'open_write': False,
        'text': 'opens a network socket or makes an HTTP request',
    },
    'environment': {
        'calls': {'os.putenv', 'os.unsetenv', 'os.chdir', 'sys.exit', 'os._exit'},
        'methods': set(),
        'open_write': False,
        'text': 'modifies the process environment or working directory, or exits the process',
    },
}

TS_EFFECTS: dict[str, dict[str, Any]] = {
    'file-write': {
        'calls': {
            'writeFileSync', 'appendFileSync', 'writeFile', 'appendFile',
            'mkdirSync', 'mkdir', 'rmSync', 'rm', 'unlinkSync', 'unlink',
            'renameSync', 'rename', 'copyFileSync', 'cpSync', 'rmdirSync',
        },
        'text': 'writes, creates, renames, or deletes files through the filesystem API',
    },
    'subprocess': {
        'calls': {'spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'},
        'text': 'spawns a child process',
    },
    'network': {
        'calls': {'fetch', 'createServer', 'WebSocket'},
        'text': 'makes a network request or opens a server/WebSocket',
    },
    'environment': {
        'calls': {'process.exit', 'process.chdir', 'process.kill'},
        'text': 'exits, kills, or changes the working directory of the process',
    },
}

STRICT_MODULE_SUMMARY_T = '{ module_id: string }'
STRUCTURED_MODULE_SUMMARY_T = (
    '{ module_id: string; path: string; defined_symbols: string[]; '
    'imported_modules: string[]; relevant: boolean }'
)
FANIN_RESULT_T = '{ repo_id: string; trace_kind: TraceKind; matched_modules: string[] }'
TRACE_KIND_T = '"cross_file_callers" | "transitive_leaf_deps" | "state_mutation_sites"'
MATCH_VERDICT_T = '"match" | "no_match"'

REPO_SERVICE_TEMPLATE = r'''const REPO_NAME: string = __REPO_NAME__;
const FILES: Record<string, string> = __FILES__;

/** Paths of every source file in this codebase snapshot, relative to the repo root, sorted. */
export function files(): string[] {
  return Object.keys(FILES).sort();
}

/** Read the exact full text of one file by repo-relative path. */
export function read(path: string): string {
  if (!Object.prototype.hasOwnProperty.call(FILES, path)) {
    throw new Error(`no file ${path} in ${REPO_NAME}; call files() to list paths`);
  }
  return FILES[path];
}

function compileSearchRegex(pattern: string, flags: unknown = ''): RegExp {
  const f = typeof flags === 'string' ? flags : (flags && typeof (flags as { flags?: unknown }).flags === 'string' ? (flags as { flags: string }).flags : '');
  try {
    return new RegExp(pattern, f.replace(/g/g, ''));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new SyntaxError(`Invalid regular expression ${JSON.stringify(pattern)}: ${error.message}. Escape literal regex metacharacters ((, [, ?, +, *) with \\\\.`);
    }
    throw error;
  }
}

/** Regular-expression search across all files (returns { path, line, text } with 1-based lines). */
export function search(pattern: string, flags: string | { flags?: string } = ''): { path: string; line: number; text: string }[] {
  const re = compileSearchRegex(pattern, flags);
  const out: { path: string; line: number; text: string }[] = [];
  for (const p of Object.keys(FILES).sort()) {
    const lines = FILES[p].split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) out.push({ path: p, line: i + 1, text: lines[i] });
    }
  }
  return out;
}

/** Read a 1-based inclusive line-numbered slice ("120: ...") of one file, bounded cleanly to valid line bounds. */
export function readLines(path: string, start: number, end: number): string {
  const lines = read(path).split('\n');
  const s = Math.max(1, Math.floor(Number.isFinite(start) ? start : 1));
  const e = Math.min(lines.length, Math.floor(Number.isFinite(end) ? end : lines.length));
  if (s > e) return '';
  const out: string[] = [];
  for (let i = s; i <= e; i++) {
    out.push(`${i}: ${lines[i - 1]}`);
  }
  return out.join('\n');
}

const DEF_HEADER_RE = /^([ \t]*)(async\s+def|def|class|export\s+(?:default\s+)?(?:async\s+)?function|export\s+(?:default\s+)?(?:abstract\s+)?class|(?:async\s+)?function)\s+[A-Za-z_$][A-Za-z0-9_$]*/;

/** List every class/def/async def/function/export function header in one file with 1-based line number and leading-space indent. */
export function definitions(path: string): { line: number; indent: number; kind: string; text: string }[] {
  const lines = read(path).split('\n');
  const out: { line: number; indent: number; kind: string; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = DEF_HEADER_RE.exec(lines[i]);
    if (m) {
      out.push({
        line: i + 1,
        indent: m[1].replace(/\t/g, '    ').length,
        kind: m[2].replace(/\s+/g, ' '),
        text: lines[i].trim(),
      });
    }
  }
  return out;
}
'''

BLIND_CODEBASE_SERVICE_TEMPLATE = r'''const REPO_ID: string = __REPO_ID__;
const MODULES: Record<string, { path: string; content: string }> = __MODULES__;

/** List the isolated module identifiers available in this codebase slice. */
export function list_modules(): string[] {
  return Object.keys(MODULES);
}

/** Read the full source code and relative path of one isolated module by module_id. */
export function read_module(args: { module_id: string }): { module_id: string; path: string; content: string } {
  if (!Object.prototype.hasOwnProperty.call(MODULES, args.module_id)) {
    throw new Error(`Unknown module ${args.module_id} in ${REPO_ID}`);
  }
  const mod = MODULES[args.module_id];
  return { module_id: args.module_id, path: mod.path, content: mod.content };
}
'''


# ------------------------------------------------------------------ helpers & license validation

def normalize_permissive_license(raw: str) -> str | None:
    """Return a canonical permissive SPDX license tag, or None if not clearly permissive."""
    text = str(raw or '').strip()
    if not text:
        return None
    # Reject explicit copyleft/proprietary indicators first.
    if re.search(r'(?i)\b(agpl|gpl|lgpl|proprietary|all rights reserved|commercial)\b', text):
        return None
    for canonical_name, pattern in PERMISSIVE_LICENSE_PATTERNS:
        if re.search(pattern, text):
            return canonical_name
    return None


def _validate_bottleneck_mode(bottleneck_mode: str) -> str:
    if bottleneck_mode not in BOTTLENECK_MODES:
        raise ValueError(
            f'unknown bottleneck_mode {bottleneck_mode!r}; expected one of {BOTTLENECK_MODES}'
        )
    return bottleneck_mode


def _nl_file_with_header(
    args: dict[str, str],
    returns: str,
    body: str,
    *,
    types: dict[str, str] | None = None,
    readout: str | None = None,
    budget: dict[str, int] | None = None,
) -> str:
    base = nl_file(args, returns, body)
    extra_lines: list[str] = []
    if readout:
        extra_lines.append(f'readout: {readout}')
    if budget:
        entries = ', '.join(f'{k}: {int(v)}' for k, v in budget.items())
        extra_lines.append(f'budget: {{ {entries} }}')
    if types:
        extra_lines.append('types:')
        for name, type_expr in types.items():
            validate_nl_type_expr(type_expr, field=f'types.{name}')
            extra_lines.append(f'  {name}: {json.dumps(type_expr)}')
    if not extra_lines:
        return base
    marker = '\n---\n'
    pos = base.find(marker)
    assert pos != -1
    return base[:pos] + '\n' + '\n'.join(extra_lines) + base[pos:]


def _repo_split(unit: str) -> str:
    """Deterministic repo-level train/dev/confirmation split (whole repo stays in one split)."""
    bucket = int(text_digest(f'real-repo-tracing|{unit}')[:8], 16) % 100
    return 'train' if bucket < 80 else ('dev' if bucket < 90 else 'confirmation')


def _held_source_groups(repo: str | Path | None = None) -> set[str]:
    """Union of all source_groups and excluded_split_groups across registered held manifests."""
    from natlang_neuralese.rl import held_eval

    groups: set[str] = set()
    for _, path in held_eval.held_manifests(repo=repo):
        try:
            groups |= set(held_eval.held_source_groups(path))
            data = json.loads(Path(path).read_text(encoding='utf-8'))
            for key in ('excluded_split_groups', 'source_groups', 'groups'):
                if isinstance(data.get(key), list):
                    groups.update(str(x) for x in data[key])
        except (OSError, json.JSONDecodeError, ValueError):
            continue
    return groups


# ------------------------------------------------------------------ Python AST analyzer

def _dotted_name(node: ast.AST | None) -> str | None:
    parts: list[str] = []
    cur = node
    while isinstance(cur, ast.Attribute):
        parts.append(cur.attr)
        cur = cur.value
    if isinstance(cur, ast.Name):
        parts.append(cur.id)
        return '.'.join(reversed(parts))
    return None


def _receiver_chain_name(node: ast.AST | None) -> str | None:
    dotted = _dotted_name(node)
    if dotted is not None:
        return dotted
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'super':
        return 'super()'
    return None


def _decorator_leaf_name(dec: ast.AST) -> str | None:
    target = dec.func if isinstance(dec, ast.Call) else dec
    if isinstance(target, ast.Name):
        return target.id
    if isinstance(target, ast.Attribute):
        return target.attr
    return None


def _is_property_node(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    return any(_decorator_leaf_name(d) in ('property', 'cached_property') for d in node.decorator_list)


def _module_prefixes(mod: str) -> set[str]:
    parts = [p for p in mod.split('.') if p]
    return {'.'.join(parts[:i]) for i in range(1, len(parts))}


def _resolve_receiver_module(receiver_chain: str, import_aliases: Mapping[str, str]) -> str | None:
    if receiver_chain in import_aliases:
        return import_aliases[receiver_chain]
    parts = receiver_chain.split('.')
    for i in range(len(parts) - 1, 0, -1):
        head = '.'.join(parts[:i])
        if head in import_aliases:
            return import_aliases[head] + '.' + '.'.join(parts[i:])
    return None


def is_verified_python_caller(
    *,
    sym: str,
    def_info: Mapping[str, Any],
    def_mod: str,
    def_short_mod: str,
    caller_info: Mapping[str, Any],
    caller_file_imports: Mapping[str, Any],
    classes_by_key: Mapping[str, set[str]] | None = None,
    same_file: bool = False,
) -> bool:
    """Verify that `caller_info` genuinely calls `sym` defined by `def_info`.

    - Skips `@property` / `@cached_property` definitions and local functions nested inside functions.
    - For top-level functions (`not is_method`):
      - Same file: requires bare `sym(...)`.
      - Cross file: requires caller file to import `sym` or its defining module/package AND invoke
        it as bare `sym(...)` or `<imported_module_alias>.sym(...)`.
    - For class methods (`is_method`):
      - Cross file: requires caller file to import the defining class or defining module/package.
      - Inspects attribute calls `(receiver_chain, sym)`, excluding known external/stdlib/builtin
        receivers and guarding generic stdlib/builtin method names when the receiver is ambiguous.
    """
    if def_info.get('is_property') or def_info.get('is_nested_func'):
        return False

    is_method = bool(def_info.get('is_method'))
    bare_calls = caller_info.get('bare_calls') or ()
    attr_calls = caller_info.get('attr_calls') or ()
    import_aliases: Mapping[str, str] = caller_file_imports.get('import_aliases') or {}
    imported_modules: set[str] = set(caller_file_imports.get('imported_modules') or ())
    direct_imported_modules: set[str] = set(caller_file_imports.get('direct_imported_modules') or ())
    imported_from_modules: Mapping[str, set[str]] = caller_file_imports.get('imported_from_modules') or {}
    imported_orig_names: Mapping[str, set[str]] = caller_file_imports.get('imported_orig_names') or {}
    wildcard_imports: set[str] = set(caller_file_imports.get('wildcard_imports') or ())

    def_pkgs = _module_prefixes(def_mod) | _module_prefixes(def_short_mod)
    def_exact_mods = {m for m in (def_mod, def_short_mod) if m}
    def_mod_and_pkgs = def_exact_mods | def_pkgs

    if not is_method:
        if same_file:
            return sym in bare_calls
        # Bare call `sym(...)`: caller file must import `sym` from defining module/package (or wildcard).
        if sym in bare_calls:
            bound_target = import_aliases.get(sym)
            if bound_target is not None:
                bound_mod = bound_target.rsplit('.', 1)[0] if '.' in bound_target else bound_target
                bound_leaf = bound_target.rsplit('.', 1)[-1]
                if bound_leaf == sym and bound_mod in def_mod_and_pkgs:
                    return True
            else:
                from_mods = imported_from_modules.get(sym) or ()
                if any(m in def_mod_and_pkgs for m in from_mods):
                    return True
                if wildcard_imports & def_mod_and_pkgs:
                    return True
        # Qualified call `<module_alias>.sym(...)`: receiver must resolve to defining module or enclosing package.
        for recv, attr in attr_calls:
            if attr != sym or not recv:
                continue
            resolved = _resolve_receiver_module(recv, import_aliases)
            if resolved and resolved in def_mod_and_pkgs:
                return True
        return False

    # Class method (`is_method` is True).
    enclosing_class = def_info.get('enclosing_class')
    if not enclosing_class:
        return False

    if not same_file:
        alias_vals = set(import_aliases.values())
        imports_class = any(m in def_mod_and_pkgs for m in (imported_orig_names.get(enclosing_class) or ()))
        imports_def_mod = bool(
            (def_exact_mods & imported_modules)
            or (def_exact_mods & alias_vals)
            or (def_pkgs & direct_imported_modules)
            or (wildcard_imports & def_mod_and_pkgs)
        )
        if not (imports_class or imports_def_mod):
            return False

    caller_class_key = None
    caller_enclosing = caller_info.get('enclosing_class')
    if caller_enclosing:
        caller_class_key = f"{caller_info['path']}:{caller_enclosing}"
    caller_bases = (classes_by_key or {}).get(caller_class_key, set()) if caller_class_key else set()
    caller_is_same_or_subclass = bool(
        caller_enclosing and (caller_enclosing == enclosing_class or enclosing_class in caller_bases)
    )

    is_ambiguous_name = sym in AMBIGUOUS_BUILTIN_METHOD_NAMES
    for recv, attr in attr_calls:
        if attr != sym:
            continue
        if recv:
            root_recv = recv.split('.', 1)[0]
            if root_recv in EXTERNAL_RECEIVERS:
                continue
            resolved = _resolve_receiver_module(recv, import_aliases)
            if resolved is not None:
                resolved_root = resolved.split('.', 1)[0]
                if resolved_root in EXTERNAL_RECEIVERS:
                    continue
                resolved_leaf = resolved.rsplit('.', 1)[-1]
                # Exclude receivers bound to an unrelated imported module/symbol.
                if resolved not in def_mod_and_pkgs and resolved_leaf != enclosing_class:
                    continue
            if is_ambiguous_name:
                if recv in ('self', 'cls', 'super()'):
                    if caller_is_same_or_subclass:
                        return True
                    continue
                if recv == enclosing_class or (resolved is not None and resolved.rsplit('.', 1)[-1] == enclosing_class):
                    return True
                continue
            return True
        else:
            # Complex expression receiver like `get_obj().method(...)` is ambiguous for generic names.
            if not is_ambiguous_name:
                return True
    return False


def _extract_written_attrs(target: ast.AST, out_attrs: set[str], out_names: set[str]) -> None:
    """Extract attribute names and bare variable names mutated by an assignment/delete target."""
    if isinstance(target, ast.Attribute):
        out_attrs.add(target.attr)
    elif isinstance(target, ast.Subscript):
        # e.g., self.cache[k] = v mutates attribute `cache`
        if isinstance(target.value, ast.Attribute):
            out_attrs.add(target.value.attr)
        elif isinstance(target.value, ast.Name):
            out_names.add(target.value.id)
    elif isinstance(target, ast.Name):
        out_names.add(target.id)
    elif isinstance(target, (ast.Tuple, ast.List)):
        for elt in target.elts:
            _extract_written_attrs(elt, out_attrs, out_names)
    elif isinstance(target, ast.Starred):
        _extract_written_attrs(target.value, out_attrs, out_names)


class _PyFileVisitor(ast.NodeVisitor):
    """Per-file Python AST scanner for cross-file calls, imports, attribute mutations, and effects."""

    def __init__(self, rel_path: str, package_name: str, module_name: str) -> None:
        self.rel_path = rel_path
        self.package_name = package_name
        self.module_name = module_name
        self.parent_pkg = module_name if rel_path.endswith('__init__.py') else module_name.rsplit('.', 1)[0]
        self.stack: list[str] = []
        self.class_stack: list[str] = []
        self.func_stack: list[str] = []
        self.functions: dict[str, dict[str, Any]] = {}
        self.classes: dict[str, set[str]] = {}
        self.duplicate: set[str] = set()
        self.raw_imports: set[str] = set()
        self.imported_names: set[str] = set()
        self.imported_modules: set[str] = set()
        self.direct_imported_modules: set[str] = set()
        self.import_aliases: dict[str, str] = {}
        self.imported_from_modules: dict[str, set[str]] = collections.defaultdict(set)
        self.imported_orig_names: dict[str, set[str]] = collections.defaultdict(set)
        self.wildcard_imports: set[str] = set()

    def _qual(self, name: str) -> str:
        return '.'.join([*self.stack, name])

    def _visit_func(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        qual = self._qual(node.name)
        key = f'{self.rel_path}:{qual}'
        if key in self.functions:
            self.duplicate.add(key)
        info: dict[str, Any] = {
            'path': self.rel_path,
            'name': node.name,
            'qualname': qual,
            'is_method': bool(self.stack),
            'enclosing_class': self.class_stack[-1] if self.class_stack else None,
            'is_nested_func': bool(self.func_stack),
            'is_property': _is_property_node(node),
            'calls': set(),
            'bare_calls': set(),
            'attr_calls': set(),
            'mutated_attrs': set(),
            'read_attrs': set(),
            'global_decls': set(),
            'written_names': set(),
            'effects': set(),
        }
        self.functions[key] = info
        self.stack.append(node.name)
        self.func_stack.append(node.name)
        for stmt in node.body:
            self._walk_own_body(stmt, info)
        self.func_stack.pop()
        self.stack.pop()
        # Global writes: names explicitly declared `global` and assigned/deleted/mutated.
        info['global_writes'] = info['global_decls'] & info['written_names']
        # Read-only attrs: attrs referenced with Load ctx that are never mutated in this function.
        info['read_only_attrs'] = info['read_attrs'] - info['mutated_attrs']

    def _walk_own_body(self, node: ast.AST, info: dict[str, Any]) -> None:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            self.visit(node)
            return
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            self.visit(node)
            return
        if isinstance(node, ast.Lambda):
            return
        if isinstance(node, ast.Global):
            info['global_decls'].update(node.names)
        elif isinstance(node, ast.Assign):
            for t in node.targets:
                _extract_written_attrs(t, info['mutated_attrs'], info['written_names'])
        elif isinstance(node, ast.AugAssign):
            _extract_written_attrs(node.target, info['mutated_attrs'], info['written_names'])
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            _extract_written_attrs(node.target, info['mutated_attrs'], info['written_names'])
        elif isinstance(node, ast.Delete):
            for t in node.targets:
                _extract_written_attrs(t, info['mutated_attrs'], info['written_names'])
        elif isinstance(node, ast.Attribute) and isinstance(node.ctx, ast.Load):
            info['read_attrs'].add(node.attr)
        elif isinstance(node, ast.Call):
            dotted = _dotted_name(node.func)
            if isinstance(node.func, ast.Name):
                info['calls'].add(node.func.id)
                info['bare_calls'].add(node.func.id)
            elif isinstance(node.func, ast.Attribute):
                info['calls'].add(node.func.attr)
                info['attr_calls'].add((_receiver_chain_name(node.func.value), node.func.attr))
            # Mutating collection method on obj.attr (e.g., self.items.append(...))
            if isinstance(node.func, ast.Attribute) and node.func.attr in PY_MUTATING_METHODS:
                if isinstance(node.func.value, ast.Attribute):
                    info['mutated_attrs'].add(node.func.value.attr)
                elif isinstance(node.func.value, ast.Name):
                    info['written_names'].add(node.func.value.id)
            # Direct I/O side-effects
            for kind, spec in PY_EFFECTS.items():
                if dotted in spec['calls'] or (
                    isinstance(node.func, ast.Attribute)
                    and node.func.attr in spec['methods']
                    and dotted not in ('str.' + node.func.attr,)
                ):
                    info['effects'].add(kind)
                if spec['open_write'] and dotted in ('open', 'io.open', 'os.open', 'codecs.open'):
                    mode = (
                        node.args[1] if len(node.args) > 1
                        else next((k.value for k in node.keywords if k.arg == 'mode'), None)
                    )
                    if isinstance(mode, ast.Constant) and isinstance(mode.value, str) and (set(mode.value) & set('wax+')):
                        info['effects'].add(kind)
        for child in ast.iter_child_nodes(node):
            self._walk_own_body(child, info)

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._visit_func(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._visit_func(node)

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        class_key = f'{self.rel_path}:{self._qual(node.name)}'
        self.classes[class_key] = {_dotted_name(b).split('.')[-1] for b in node.bases if _dotted_name(b)}
        self.stack.append(node.name)
        self.class_stack.append(node.name)
        self.generic_visit(node)
        self.class_stack.pop()
        self.stack.pop()

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            self.raw_imports.add(alias.name)
            self.imported_modules.add(alias.name)
            self.direct_imported_modules.add(alias.name)
            if alias.asname:
                self.imported_names.add(alias.asname)
                self.import_aliases[alias.asname] = alias.name
            else:
                parts = alias.name.split('.')
                self.imported_names.add(parts[0])
                for i in range(1, len(parts) + 1):
                    prefix = '.'.join(parts[:i])
                    self.import_aliases[prefix] = prefix

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        base = node.module or ''
        if node.level:
            parts = self.parent_pkg.split('.')
            keep = max(0, len(parts) - node.level + 1)
            prefix = parts[:keep]
            base = '.'.join(p for p in [*prefix, *([node.module] if node.module else [])] if p)
        if base:
            self.raw_imports.add(base)
            if node.module:
                self.imported_modules.add(base)
        for alias in node.names:
            if alias.name == '*':
                if base:
                    self.wildcard_imports.add(base)
                    self.imported_modules.add(base)
                continue
            full = f'{base}.{alias.name}' if base else alias.name
            self.raw_imports.add(full)
            local = alias.asname or alias.name
            self.imported_names.add(local)
            self.import_aliases[local] = full
            if base:
                self.imported_from_modules[local].add(base)
                self.imported_orig_names[alias.name].add(base)
                if not node.module:
                    self.imported_modules.add(full)

    def file_import_info(self) -> dict[str, Any]:
        return {
            'imported_names': set(self.imported_names),
            'imported_modules': set(self.imported_modules),
            'direct_imported_modules': set(self.direct_imported_modules),
            'import_aliases': dict(self.import_aliases),
            'imported_from_modules': {k: set(v) for k, v in self.imported_from_modules.items()},
            'imported_orig_names': {k: set(v) for k, v in self.imported_orig_names.items()},
            'wildcard_imports': set(self.wildcard_imports),
        }


def analyze_python_repo(files: Mapping[str, str], package_name: str) -> dict[str, Any]:
    """Analyze a Python repository snapshot via `ast` for callers, import graph, mutations, and effects."""
    module_to_path: dict[str, str] = {}
    path_to_module: dict[str, str] = {}
    path_to_short_module: dict[str, str] = {}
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
        path_to_short_module[rel_path] = short_mod

    functions: dict[str, dict[str, Any]] = {}
    classes: dict[str, set[str]] = {}
    imports: dict[str, set[str]] = {p: set() for p in sorted(files) if p.endswith('.py')}
    file_imports: dict[str, dict[str, Any]] = {}

    for rel_path in sorted(imports):
        text = files[rel_path]
        try:
            tree = ast.parse(text)
        except (SyntaxError, ValueError):
            file_imports[rel_path] = {
                'imported_names': set(),
                'imported_modules': set(),
                'direct_imported_modules': set(),
                'import_aliases': {},
                'imported_from_modules': {},
                'imported_orig_names': {},
                'wildcard_imports': set(),
            }
            continue
        visitor = _PyFileVisitor(rel_path, package_name, path_to_module[rel_path])
        visitor.visit(tree)
        file_imports[rel_path] = visitor.file_import_info()
        classes.update(visitor.classes)
        for key, info in visitor.functions.items():
            if key not in visitor.duplicate:
                functions[key] = info
        for raw in visitor.raw_imports:
            target = module_to_path.get(raw)
            if target is None and '.' in raw:
                target = module_to_path.get(raw.rsplit('.', 1)[0])
            if target and target != rel_path:
                imports[rel_path].add(target)

    return {
        'language': 'python',
        'functions': functions,
        'classes': classes,
        'imports': {p: sorted(targets) for p, targets in imports.items()},
        'file_imports': file_imports,
        'path_to_module': path_to_module,
        'path_to_short_module': path_to_short_module,
    }


# ------------------------------------------------------------------ TypeScript structural analyzer

def _strip_ts_comments_and_strings(text: str) -> str:
    """Replace TS comments and string/template contents with spaces, preserving newlines and braces."""
    out: list[str] = []
    i, n = 0, len(text)
    while i < n:
        ch = text[i]
        if ch == '/' and i + 1 < n and text[i + 1] == '/':
            while i < n and text[i] != '\n':
                out.append(' ')
                i += 1
            continue
        if ch == '/' and i + 1 < n and text[i + 1] == '*':
            out.append('  ')
            i += 2
            while i < n and not (text[i] == '*' and i + 1 < n and text[i + 1] == '/'):
                out.append('\n' if text[i] == '\n' else ' ')
                i += 1
            if i < n:
                out.append('  ')
                i += 2
            continue
        if ch in ('"', "'", '`'):
            quote = ch
            out.append(' ')
            i += 1
            while i < n:
                if text[i] == '\\' and i + 1 < n:
                    out.append('  ')
                    i += 2
                    continue
                if text[i] == quote:
                    out.append(' ')
                    i += 1
                    break
                out.append('\n' if text[i] == '\n' else ' ')
                i += 1
            continue
        out.append(ch)
        i += 1
    return ''.join(out)


def _find_matching_brace(code: str, open_idx: int) -> int:
    depth = 0
    for i in range(open_idx, len(code)):
        if code[i] == '{':
            depth += 1
        elif code[i] == '}':
            depth -= 1
            if depth == 0:
                return i
    return -1


def _resolve_ts_import(from_path: str, spec: str, known_files: Mapping[str, str]) -> str | None:
    if not spec.startswith('.'):
        return None
    base_dir = PurePosixPath(from_path).parent
    raw_joined = PurePosixPath(os.path.normpath(str(base_dir / spec)))
    stem = str(raw_joined)
    if stem.endswith(('.js', '.mjs', '.cjs')):
        stem = stem.rsplit('.', 1)[0]
    for candidate in (f'{stem}.ts', f'{stem}.tsx', f'{stem}/index.ts', f'{stem}/index.tsx', stem):
        if candidate in known_files and candidate != from_path:
            return candidate
    return None


_TS_IMPORT_RE = re.compile(
    r'''(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]'''
)
_TS_FUNC_RE = re.compile(
    r'''(?:^|\n)[ \t]*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)[^{;\n]*\{'''
)
_TS_ARROW_RE = re.compile(
    r'''(?:^|\n)[ \t]*(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=>\s*\{'''
)
_TS_CALL_RE = re.compile(r'(?:\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\.\s*)?\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(')
_TS_ATTR_WRITE_RE = re.compile(r'\b[A-Za-z_$][A-Za-z0-9_$]*\.([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:\[[^\]]+\])?\s*(?:[+\-*/%&|^]?=(?!=))')
_TS_ATTR_MUT_METHOD_RE = re.compile(
    r'\b[A-Za-z_$][A-Za-z0-9_$]*\.([A-Za-z_$][A-Za-z0-9_$]*)\.(' + '|'.join(sorted(TS_MUTATING_METHODS)) + r')\s*\('
)
_TS_ATTR_READ_RE = re.compile(r'\b[A-Za-z_$][A-Za-z0-9_$]*\.([A-Za-z_$][A-Za-z0-9_$]*)\b')
_TS_KEYWORDS: frozenset[str] = frozenset({
    'if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'typeof', 'void',
    'delete', 'await', 'function', 'class', 'super', 'import', 'throw',
})


def analyze_typescript_repo(files: Mapping[str, str]) -> dict[str, Any]:
    """Pure-Python structural TypeScript analyzer for callers, imports, mutations, and effects."""
    ts_files = {p: t for p, t in sorted(files.items()) if p.endswith(('.ts', '.tsx')) and not p.endswith('.d.ts')}
    functions: dict[str, dict[str, Any]] = {}
    imports: dict[str, set[str]] = {p: set() for p in ts_files}

    for rel_path, raw_text in ts_files.items():
        for match in _TS_IMPORT_RE.finditer(raw_text):
            resolved = _resolve_ts_import(rel_path, match.group(1), ts_files)
            if resolved:
                imports[rel_path].add(resolved)

        cleaned = _strip_ts_comments_and_strings(raw_text)
        seen_spans: list[tuple[int, int]] = []
        for pattern in (_TS_FUNC_RE, _TS_ARROW_RE):
            for match in pattern.finditer(cleaned):
                name = match.group(1)
                brace_start = match.end() - 1
                brace_end = _find_matching_brace(cleaned, brace_start)
                if brace_end < 0:
                    continue
                if any(s <= brace_start <= e for s, e in seen_spans):
                    continue
                seen_spans.append((brace_start, brace_end))
                body = cleaned[brace_start + 1 : brace_end]
                key = f'{rel_path}:{name}'
                if key in functions:
                    continue
                calls: set[str] = set()
                bare_calls: set[str] = set()
                attr_calls: set[tuple[str | None, str]] = set()
                effects: set[str] = set()
                for cm in _TS_CALL_RE.finditer(body):
                    owner, callee = cm.group(1) or '', cm.group(2)
                    if callee in _TS_KEYWORDS:
                        continue
                    calls.add(callee)
                    if owner:
                        attr_calls.add((owner, callee))
                    else:
                        bare_calls.add(callee)
                    full = f'{owner}.{callee}' if owner else callee
                    for kind, spec in TS_EFFECTS.items():
                        if callee in spec['calls'] or full in spec['calls']:
                            effects.add(kind)
                mutated = {m.group(1) for m in _TS_ATTR_WRITE_RE.finditer(body)}
                mutated |= {m.group(1) for m in _TS_ATTR_MUT_METHOD_RE.finditer(body)}
                reads = {m.group(1) for m in _TS_ATTR_READ_RE.finditer(body)} - mutated
                functions[key] = {
                    'path': rel_path,
                    'name': name,
                    'qualname': name,
                    'is_method': False,
                    'enclosing_class': None,
                    'is_nested_func': False,
                    'is_property': False,
                    'calls': calls,
                    'bare_calls': bare_calls,
                    'attr_calls': attr_calls,
                    'mutated_attrs': mutated,
                    'read_only_attrs': reads,
                    'global_writes': set(),
                    'effects': effects,
                }

    return {
        'language': 'typescript',
        'functions': functions,
        'imports': {p: sorted(targets) for p, targets in imports.items()},
    }


def analyze_repo(files: Mapping[str, str], *, package_name: str, language: str) -> dict[str, Any]:
    if language == 'python':
        return analyze_python_repo(files, package_name)
    if language == 'typescript':
        return analyze_typescript_repo(files)
    raise ValueError(f'unsupported language {language!r}')


# ------------------------------------------------------------------ exact oracle mining

def compute_transitive_leaf_deps(imports: Mapping[str, Sequence[str]], entry: str) -> tuple[list[str], int, list[str]]:
    """Return `(sorted_leaves, max_depth_to_leaf, intermediate_nodes)` for `entry` in `imports`."""
    visited: dict[str, int] = {entry: 0}
    queue: collections.deque[str] = collections.deque([entry])
    while queue:
        cur = queue.popleft()
        cur_depth = visited[cur]
        for nxt in imports.get(cur, ()):
            if nxt not in visited:
                visited[nxt] = cur_depth + 1
                queue.append(nxt)
    reachable = {m: d for m, d in visited.items() if m != entry}
    leaves = sorted(m for m in reachable if not imports.get(m))
    intermediates = sorted(m for m in reachable if imports.get(m))
    max_leaf_depth = max((reachable[m] for m in leaves), default=0)
    return leaves, max_leaf_depth, intermediates


def mine_tracing_questions(analysis: Mapping[str, Any], *, rng: random.Random) -> list[dict[str, Any]]:
    """Mine exact programmatic questions for all three cross-file tracing families."""
    functions: Mapping[str, Mapping[str, Any]] = analysis['functions']
    imports: Mapping[str, Sequence[str]] = analysis['imports']
    language = str(analysis['language'])
    effects_meta = PY_EFFECTS if language == 'python' else TS_EFFECTS
    questions: list[dict[str, Any]] = []

    # 1. cross_file_callers: uniquely defined symbol in file A called from >= 2 sites in files B != A.
    defs_by_name: dict[str, list[str]] = collections.defaultdict(list)
    for key, info in functions.items():
        defs_by_name[info['name']].append(key)

    callers_by_name: dict[str, list[str]] = collections.defaultdict(list)
    for key, info in functions.items():
        for called in info['calls']:
            callers_by_name[called].append(key)

    file_imports: Mapping[str, Mapping[str, Any]] = analysis.get('file_imports') or {}
    path_to_module: Mapping[str, str] = analysis.get('path_to_module') or {}
    path_to_short_module: Mapping[str, str] = analysis.get('path_to_short_module') or {}
    classes_by_key: Mapping[str, set[str]] = analysis.get('classes') or {}

    for sym, def_keys in sorted(defs_by_name.items()):
        if len(def_keys) != 1 or sym.startswith('_') or len(sym) <= 3:
            continue
        def_key = def_keys[0]
        def_info = functions[def_key]
        if def_info.get('is_property') or def_info.get('is_nested_func'):
            continue
        def_path = def_info['path']
        candidate_callers = callers_by_name.get(sym, ())
        if language == 'python' and file_imports:
            def_mod = path_to_module.get(def_path, '')
            def_short_mod = path_to_short_module.get(def_path, def_mod)
            cross_callers = sorted({
                c for c in candidate_callers
                if functions[c]['path'] != def_path
                and is_verified_python_caller(
                    sym=sym,
                    def_info=def_info,
                    def_mod=def_mod,
                    def_short_mod=def_short_mod,
                    caller_info=functions[c],
                    caller_file_imports=file_imports.get(functions[c]['path'], {}),
                    classes_by_key=classes_by_key,
                    same_file=False,
                )
            })
            same_file_callers = sorted({
                c for c in candidate_callers
                if functions[c]['path'] == def_path
                and c != def_key
                and is_verified_python_caller(
                    sym=sym,
                    def_info=def_info,
                    def_mod=def_mod,
                    def_short_mod=def_short_mod,
                    caller_info=functions[c],
                    caller_file_imports=file_imports.get(def_path, {}),
                    classes_by_key=classes_by_key,
                    same_file=True,
                )
            })
        else:
            cross_callers = sorted({
                c for c in candidate_callers
                if functions[c]['path'] != def_path
                and def_path in imports.get(functions[c]['path'], ())
            })
            same_file_callers = sorted({c for c in candidate_callers if functions[c]['path'] == def_path and c != def_key})
        cross_files = sorted({functions[c]['path'] for c in cross_callers})
        if 2 <= len(cross_callers) <= 10 and len(cross_files) >= 1:
            near_misses = [def_key, *same_file_callers[:1]]
            questions.append({
                'family': 'cross_file_callers',
                'subkind': 'symbol',
                'target': sym,
                'def_path': def_path,
                'def_key': def_key,
                'answer': cross_callers,
                'positive_files': sorted({def_path, *cross_files}),
                'matched_files': cross_files,
                'near_misses': near_misses,
            })

    # 2. transitive_leaf_deps: entry module with multi-hop (depth >= 2) transitive leaves.
    for entry in sorted(imports):
        leaves, max_depth, intermediates = compute_transitive_leaf_deps(imports, entry)
        direct = sorted(imports.get(entry, ()))
        if max_depth >= 2 and 1 <= len(leaves) <= 10:
            near_miss_lists: list[list[str]] = []
            if direct and sorted(direct) != leaves:
                near_miss_lists.append(direct)
            if intermediates:
                near_miss_lists.append(sorted({*leaves, intermediates[0]}))
            questions.append({
                'family': 'transitive_leaf_deps',
                'subkind': 'import-leaves',
                'target': entry,
                'entry_path': entry,
                'answer': leaves,
                'positive_files': sorted({entry, *intermediates, *leaves}),
                'matched_files': leaves,
                'near_miss_lists': near_miss_lists,
                'max_depth': max_depth,
            })

    # 3a. state_mutation_sites: attribute mutations across >= 2 files.
    attr_mutators: dict[str, list[str]] = collections.defaultdict(list)
    attr_readers: dict[str, list[str]] = collections.defaultdict(list)
    for key, info in functions.items():
        for attr in info['mutated_attrs']:
            if not attr.startswith('__') and len(attr) > 2:
                attr_mutators[attr].append(key)
        for attr in info['read_only_attrs']:
            if not attr.startswith('__') and len(attr) > 2:
                attr_readers[attr].append(key)

    for attr, mut_keys in sorted(attr_mutators.items()):
        sites = sorted(set(mut_keys))
        mut_files = sorted({functions[k]['path'] for k in sites})
        if 2 <= len(sites) <= 10 and len(mut_files) >= 2:
            read_only = sorted(set(attr_readers.get(attr, ())) - set(sites))
            questions.append({
                'family': 'state_mutation_sites',
                'subkind': 'attr-mutation',
                'target': attr,
                'answer': sites,
                'positive_files': mut_files,
                'matched_files': mut_files,
                'near_misses': read_only[:2],
            })

    # 3b. state_mutation_sites: direct I/O side-effects across >= 2 files.
    for kind, spec in sorted(effects_meta.items()):
        sites = sorted(k for k, info in functions.items() if kind in info['effects'])
        eff_files = sorted({functions[k]['path'] for k in sites})
        if 2 <= len(sites) <= 12 and len(eff_files) >= 2:
            questions.append({
                'family': 'state_mutation_sites',
                'subkind': f'io-{kind}',
                'target': kind,
                'effect_text': spec['text'],
                'answer': sites,
                'positive_files': eff_files,
                'matched_files': eff_files,
                'near_misses': [],
            })

    rng.shuffle(questions)
    return questions


# ------------------------------------------------------------------ repo loaders (real local repos / site-packages)

def load_local_repo(
    repo_dir: str | Path,
    *,
    name: str,
    license_: str,
    upstream: str,
    language: str = 'python',
    revision: str = '',
    source_group: str | None = None,
    max_files: int = 200,
    max_bytes: int = 2_000_000,
) -> dict[str, Any]:
    """Load a real local open-source repository directory with permissive license check."""
    norm_lic = normalize_permissive_license(license_)
    if not norm_lic:
        raise ValueError(f'repository {name!r} license {license_!r} is not permissively licensed')
    root = Path(repo_dir).resolve()
    if not root.is_dir():
        raise FileNotFoundError(f'repository directory does not exist: {root}')
    exts = ('.py',) if language == 'python' else ('.ts', '.tsx')
    files: dict[str, str] = {}
    total_bytes = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith('.'))
        for fname in sorted(filenames):
            if not fname.endswith(exts) or fname.endswith('.d.ts') or '.test.' in fname:
                continue
            full = Path(dirpath) / fname
            try:
                text = full.read_text(encoding='utf-8')
            except (UnicodeDecodeError, OSError):
                continue
            rel = full.relative_to(root).as_posix()
            if len(files) >= max_files or total_bytes + len(text) > max_bytes:
                break
            files[rel] = text
            total_bytes += len(text)
    unit = source_group or (f'codebase:py:{name}' if language == 'python' else f'repo-trace:{language}:{name}')
    return {
        'name': name,
        'language': language,
        'upstream': upstream,
        'revision': revision,
        'license': norm_lic,
        'unit': unit,
        'source_groups': sorted({unit, f'repo-trace:{language}:{name}'}),
        'files': files,
    }


def _default_python_site_roots() -> list[str]:
    roots: list[str] = []
    venv_site = resolve_str('repo', '.venv-neuralese', 'lib', 'python3.12', 'site-packages')
    if os.path.isdir(venv_site):
        roots.append(venv_site)
    stdlib = sysconfig.get_paths().get('stdlib')
    if stdlib and os.path.isdir(stdlib):
        roots.append(stdlib)
    return roots


def _package_version_and_license(name: str, root: str) -> tuple[str, str | None]:
    stdlib = sysconfig.get_paths().get('stdlib')
    if stdlib and os.path.realpath(root) == os.path.realpath(stdlib):
        import platform
        return f'python-stdlib-{platform.python_version()}', 'PSF-2.0'
    for dist in importlib.metadata.distributions(path=[root]):
        top = (dist.read_text('top_level.txt') or '').split()
        if name in top or any(str(f).startswith(name + '/') for f in (dist.files or [])[:50]):
            meta = dist.metadata
            raw_lic = (
                meta.get('License-Expression')
                or (meta.get('License') or '').split('\n')[0][:120]
                or next(
                    (c.split('::')[-1].strip() for c in meta.get_all('Classifier') or [] if c.startswith('License ::')),
                    '',
                )
            )
            return str(dist.version), normalize_permissive_license(raw_lic)
    return 'unknown', None


def discover_permissive_python_packages(
    site_roots: Sequence[str] | None = None,
    *,
    max_packages: int | None = None,
    repo: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Discover real installed permissively-licensed Python packages strictly outside held sets."""
    held_groups = _held_source_groups(repo=repo)
    roots = list(site_roots) if site_roots is not None else _default_python_site_roots()
    seen: set[str] = set()
    repos: list[dict[str, Any]] = []
    skip_pkgs = {'site-packages', 'idlelib', 'lib2to3', 'encodings', 'cuda', 'tzdata', 'test'}

    for root in roots:
        if not os.path.isdir(root):
            continue
        for name in sorted(os.listdir(root)):
            if name in seen or name in skip_pkgs or name.startswith(('_', '.')) or name.endswith(('dist-info', 'egg-info')):
                continue
            pkg_dir = os.path.join(root, name)
            if not os.path.isdir(pkg_dir):
                continue
            # Fail-closed exclusion of any package appearing in held-v2/v3/v4!
            py_group = f'codebase:py:{name}'
            if py_group in held_groups or f'ext-unit:codebase-py:{py_group}' in held_groups:
                continue
            version, norm_lic = _package_version_and_license(name, root)
            if not norm_lic:
                continue
            repo_spec = load_local_repo(
                pkg_dir,
                name=name,
                license_=norm_lic,
                upstream=f'pypi:{name}',
                language='python',
                revision=version,
                source_group=py_group,
                max_files=80,
                max_bytes=600_000,
            )
            if len(repo_spec['files']) < 4:
                continue
            seen.add(name)
            repos.append(repo_spec)
            if max_packages is not None and len(repos) >= max_packages:
                return repos
    return repos


# ------------------------------------------------------------------ program builders

def _build_repo_service(repo_name: str, files: Mapping[str, str]) -> str:
    return (
        REPO_SERVICE_TEMPLATE
        .replace('__REPO_NAME__', json.dumps(repo_name))
        .replace('__FILES__', json.dumps(dict(sorted(files.items())), ensure_ascii=False))
    )


def _build_blind_codebase_service(repo_id: str, slot_modules: Sequence[tuple[str, str, str]]) -> str:
    mod_map = {slot_id: {'path': rel_path, 'content': content} for slot_id, rel_path, content in slot_modules}
    return (
        BLIND_CODEBASE_SERVICE_TEMPLATE
        .replace('__REPO_ID__', json.dumps(repo_id))
        .replace('__MODULES__', json.dumps(mod_map, ensure_ascii=False))
    )


def _select_closed_snapshot(
    files: Mapping[str, str],
    required_files: Sequence[str],
    *,
    max_files: int = 24,
    max_bytes: int = 180_000,
) -> dict[str, str]:
    """Select a deterministic self-contained snapshot of real files containing all required files + siblings."""
    if len(files) <= max_files and sum(len(t) for t in files.values()) <= max_bytes:
        return dict(sorted(files.items()))
    chosen: dict[str, str] = {}
    total = 0
    for path in sorted(set(required_files)):
        if path in files:
            chosen[path] = files[path]
            total += len(files[path])
    for path in sorted(files):
        if path in chosen:
            continue
        if len(chosen) >= max_files or total + len(files[path]) > max_bytes:
            continue
        chosen[path] = files[path]
        total += len(files[path])
    return dict(sorted(chosen.items()))


def _question_instruction(q: Mapping[str, Any], language: str) -> str:
    lang_label = 'Python' if language == 'python' else 'TypeScript'
    fam = q['family']
    if fam == 'cross_file_callers':
        return (
            f'repo is a {lang_label} codebase served file by file. The symbol `{q["target"]}` is defined in '
            f'`{q["def_path"]}`. Find every function or method in OTHER files (strictly excluding `{q["def_path"]}`) '
            f'whose own body calls `{q["target"]}` (as `{q["target"]}(...)` or `obj.{q["target"]}(...)`). '
            'Return each caller as a `"path:qualified.name"` string.'
        )
    if fam == 'transitive_leaf_deps':
        return (
            f'repo is a {lang_label} codebase served file by file. Starting from entry module `{q["target"]}`, '
            'follow all intra-repo imports transitively across files. Return every reachable leaf dependency '
            '(a reachable module other than the entry module that has ZERO outgoing intra-repo imports) as '
            'its repo-relative file path.'
        )
    if q['subkind'] == 'attr-mutation':
        return (
            f'repo is a {lang_label} codebase served file by file. Find every function or method across all '
            f'modules whose own body mutates the attribute `.{q["target"]}` (assignment, augmented assignment, '
            f'subscript write on `.{q["target"]}`, delete, or a mutating collection call on `.{q["target"]}`). '
            'Ignore functions that only read `.{target}` without mutating it. Return each site as '
            '"path:qualified.name".'
        ).format(target=q['target'])
    return (
        f'repo is a {lang_label} codebase served file by file. Find every function or method across all modules '
        f'whose own body directly {q["effect_text"]}. Return each site as "path:qualified.name".'
    )


def build_direct_tracing_case(
    repo_spec: Mapping[str, Any],
    question: Mapping[str, Any],
    *,
    peer_answers: Sequence[list[str]],
    split: str | None = None,
) -> dict[str, Any] | None:
    """Build one direct multi-file tracing case (`cross_file_callers`, `transitive_leaf_deps`, `state_mutation_sites`)."""
    files = repo_spec['files']
    language = repo_spec['language']
    name = repo_spec['name']
    # Ensure exact self-contained snapshot & re-verify exact oracle over the served subset!
    snapshot = _select_closed_snapshot(files, question['positive_files'])
    if len(snapshot) < len(files):
        sub_analysis = analyze_repo(snapshot, package_name=name, language=language)
        sub_questions = mine_tracing_questions(sub_analysis, rng=random.Random(0))
        match = next(
            (sq for sq in sub_questions if sq['family'] == question['family'] and sq['target'] == question['target'] and sq['subkind'] == question['subkind']),
            None,
        )
        if match is None:
            return None
        question = match

    answer = list(question['answer'])
    if not answer:
        return None

    wrong: list[list[str]] = []
    if len(answer) > 1:
        wrong.append(answer[:-1])
    for nm in question.get('near_misses') or ():
        if nm not in answer:
            wrong.append(sorted({*answer, nm}))
    for nml in question.get('near_miss_lists') or ():
        if sorted(nml) != sorted(answer):
            wrong.append(sorted(nml))
    for peer in peer_answers:
        if sorted(peer) != sorted(answer):
            wrong.append(sorted(peer))
            break
    # Deduplicate wrong answers
    dedup_wrong: list[list[str]] = []
    seen_w = {json.dumps(sorted(answer))}
    for w in wrong:
        key = json.dumps(sorted(w))
        if w and key not in seen_w:
            seen_w.add(key)
            dedup_wrong.append(w)
    if not dedup_wrong:
        dedup_wrong.append(['nonexistent.py:wrong'])

    aliases = [list(reversed(answer))] if len(answer) > 1 else [list(answer)]
    fam = question['family']
    item_id = f'{name}:{fam}:{question["subkind"]}:{question["target"]}'
    eff_split = split or _repo_split(repo_spec['unit'])
    instruction = _question_instruction(question, language)

    smoke_spec = {
        'name': f'real_repo_{fam}',
        'program': 'trace-repo',
        'depth': 1,
        'producers': [],
        'relay': False,
        'typed_neuralese': False,
        'iterate': False,
        'functions': 1,
        'smoke': {
            'root': [['return_result', {'status': 'success', 'value': answer}]],
            'children': {},
        },
    }

    case = make_case(
        source=SOURCE,
        family=fam,
        shape=f'repo-trace-{language}-{fam.replace("_", "-")}',
        upstream=repo_spec['upstream'],
        upstream_id=item_id,
        upstream_split=eff_split,
        unit=repo_spec['unit'],
        groups=list(repo_spec['source_groups']),
        root_name='trace_repo',
        args={},
        returns='string[]',
        instruction=instruction,
        inputs={},
        expected=answer,
        oracle={'level': 'normalized', 'normalization': 'answer-list'},
        level=3 if fam == 'transitive_leaf_deps' else 2,
        license_=repo_spec['license'],
        services={'repo': _build_repo_service(name, snapshot)},
        slice_='inline_placement',
        domain='relational',
        reference_root=[['return_result', {'status': 'success', 'value': answer}]],
        wrong=dedup_wrong[:4],
        aliases=aliases,
        revision=repo_spec['revision'],
        split=eff_split,
        framing='plain',
    )
    case['source_groups'] = list(repo_spec['source_groups'])
    case['curriculum']['split_group'] = repo_spec['unit']
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['real_repo_tracing'] = {
        'repo': name,
        'language': language,
        'family': fam,
        'subkind': question['subkind'],
        'target': question['target'],
        'license': repo_spec['license'],
        'served_files': len(snapshot),
    }
    return case


def build_fanin_program_files(*, bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE) -> dict[str, str]:
    """Build the 3-file strict blind-parent Neuralese fan-in program for cross-file codebase tracing."""
    _validate_bottleneck_mode(bottleneck_mode)
    strict = bottleneck_mode == 'strict_handle'
    summary_t = STRICT_MODULE_SUMMARY_T if strict else STRUCTURED_MODULE_SUMMARY_T

    root_types = {
        'TraceKind': TRACE_KIND_T,
        'ModuleSummary': summary_t,
        'FaninTraceResult': FANIN_RESULT_T,
    }
    trace_codebase = _nl_file_with_header(
        args={
            'repo_id': 'string',
            'module_ids': 'string[]',
            'trace_kind': 'TraceKind',
            'query': 'string',
        },
        returns='FaninTraceResult',
        types=root_types,
        body=(
            'Answer the cross-file codebase tracing query across the isolated modules in module_ids.\n\n'
            'You are a BLIND parent: you do NOT have access to raw source code (`codebase` is scoped exclusively '
            'to `inspect_module`). Orchestrate the fan-in in one eval:\n'
            '1. Run `const summaries = await Promise.all(module_ids.map(id => inspect_module(id, query)));` '
            'to obtain one private `Neuralese<ModuleSummary>` handle per module.\n'
            '2. Decide for every candidate module in parallel using ALL summaries:\n'
            '   `const checks = await Promise.all(module_ids.map(async id => [id, (await decide(judge_module_match, id, query, summaries)).value] as const));`\n'
            '3. Collect `const matched_modules = checks.filter(([, v]) => v === "match").map(([id]) => id).sort();`.\n'
            '4. Return `{ repo_id, trace_kind, matched_modules }`.'
        ),
    )

    if strict:
        inspect_body = (
            'Inspect one isolated source module and encode its path, imports, function/method definitions, '
            'outgoing calls, attribute mutations, and I/O side-effects into the returned private '
            '`Neuralese<ModuleSummary>` state.\n\n'
            '1. Read the module via `await codebase.read_module({ module_id })`.\n'
            '2. Return ONLY the opaque handle `{ module_id }`.'
        )
    else:
        inspect_body = (
            'Inspect one isolated source module and return its structured summary.\n\n'
            '1. Read the module via `await codebase.read_module({ module_id })`.\n'
            '2. Record its `path`, key `defined_symbols`, `imported_modules`, and `relevant` flag.\n'
            '3. Return `{ module_id, path, defined_symbols, imported_modules, relevant }`.'
        )

    inspect_module = _nl_file_with_header(
        args={'module_id': 'string', 'query': 'string'},
        returns='Neuralese<ModuleSummary>',
        types={'ModuleSummary': summary_t},
        body=inspect_body,
    )

    judge_module_match = _nl_file_with_header(
        args={
            'candidate_module_id': 'string',
            'query': 'string',
            'summaries': 'Neuralese<ModuleSummary>[]',
        },
        returns=MATCH_VERDICT_T,
        types={'ModuleSummary': summary_t},
        readout='decision',
        body=(
            'Using ONLY the cross-module `Neuralese<ModuleSummary>` handles in summaries, decide whether '
            '`candidate_module_id` belongs to the exact answer set for `query` ("match") or does not ("no_match").\n'
            'Synthesize cross-file relationships (definitions, callers, transitive import chains, or state '
            'mutations) across all handles in `summaries`.'
        ),
    )

    return {
        'trace_codebase.nl': trace_codebase,
        'trace_codebase/inspect_module.nl': inspect_module,
        'trace_codebase/judge_module_match.nl': judge_module_match,
    }


def build_strict_neuralese_fanin_case(
    repo_spec: Mapping[str, Any],
    question: Mapping[str, Any],
    *,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    max_modules: int = 6,
    split: str | None = None,
) -> dict[str, Any] | None:
    """Build a strict blind-parent Neuralese fan-in case over 4-6 isolated real modules."""
    _validate_bottleneck_mode(bottleneck_mode)
    files = repo_spec['files']
    pos_files = [p for p in question['positive_files'] if p in files]
    matched_paths = set(question['matched_files']) & set(pos_files)
    if not matched_paths or len(pos_files) > max_modules:
        return None

    # Add real non-empty distractor modules from the same repo so blind parent must genuinely discriminate!
    selected_paths = list(pos_files)
    for p in sorted(files):
        if len(selected_paths) >= max_modules:
            break
        if p not in selected_paths and files[p].strip():
            selected_paths.append(p)
    for p in sorted(files):
        if len(selected_paths) >= max_modules:
            break
        if p not in selected_paths:
            selected_paths.append(p)
    if len(selected_paths) < 3 or len(matched_paths) >= len(selected_paths):
        return None

    selected_paths.sort()
    slot_modules = [(f'mod-{i + 1}', p, files[p]) for i, p in enumerate(selected_paths)]
    path_to_slot = {p: slot_id for slot_id, p, _ in slot_modules}
    module_ids = [slot_id for slot_id, _, _ in slot_modules]
    matched_slots = sorted(path_to_slot[p] for p in matched_paths)
    unmatched_slots = [s for s in module_ids if s not in matched_slots]
    if not matched_slots or not unmatched_slots:
        return None

    fam = question['family']
    if fam == 'cross_file_callers':
        query = (
            f'Which module_ids contain a function/method that calls `{question["target"]}` '
            f'(defined in another module, `{path_to_slot[question["def_path"]]}`)? '
            f'Exclude the defining module `{path_to_slot[question["def_path"]]}` itself.'
        )
    elif fam == 'transitive_leaf_deps':
        entry_slot = path_to_slot[question['entry_path']]
        query = (
            f'Starting from entry module `{entry_slot}`, follow intra-repo imports transitively across modules. '
            f'Which module_ids are reachable leaf dependencies (reachable from `{entry_slot}`, distinct from '
            f'`{entry_slot}`, with zero outgoing imports into any other module in this set)?'
        )
    elif question['subkind'] == 'attr-mutation':
        query = (
            f'Which module_ids contain a function/method that mutates attribute `.{question["target"]}` '
            '(ignoring modules that only read it)?'
        )
    else:
        query = (
            f'Which module_ids contain a function/method that directly {question["effect_text"]}?'
        )

    repo_id = f'repo-{repo_spec["name"]}-{text_digest(fam + "|" + str(question["target"]))[:8]}'
    expected = {
        'repo_id': repo_id,
        'trace_kind': fam,
        'matched_modules': matched_slots,
    }
    program_files = build_fanin_program_files(bottleneck_mode=bottleneck_mode)
    root_text = program_files['trace_codebase.nl']
    extra_files = {k: v for k, v in program_files.items() if k != 'trace_codebase.nl'}
    codebase_service = _build_blind_codebase_service(repo_id, slot_modules)

    wrong = [
        {**expected, 'matched_modules': sorted({*matched_slots, unmatched_slots[0]})},
        {**expected, 'matched_modules': (matched_slots[:-1] if len(matched_slots) > 1 else [unmatched_slots[0]])},
    ]
    aliases = [{
        'matched_modules': matched_slots,
        'trace_kind': fam,
        'repo_id': repo_id,
    }]

    smoke_root_code = (
        'const summaries = await Promise.all(module_ids.map(id => inspect_module(id, query)));\n'
        'const checks = await Promise.all(module_ids.map(async id => [id, (await decide(judge_module_match, id, query, summaries)).value] as const));\n'
        'const matched_modules = checks.filter(([, v]) => v === "match").map(([id]) => id).sort();\n'
        'return { repo_id, trace_kind, matched_modules };'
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
                'defined_symbols': [],
                'imported_modules': [],
                'relevant': slot_id in matched_slots,
            }
            for slot_id, rel_path, _ in slot_modules
        }
        inspect_code = (
            'const mod = await codebase.read_module({ module_id });\n'
            'if (typeof mod.content !== "string") throw new Error("missing module");\n'
            f'const TABLE: Record<string, {STRUCTURED_MODULE_SUMMARY_T}> = {json.dumps(slot_table, ensure_ascii=False)};\n'
            'return TABLE[module_id];'
        )

    judge_matches = [
        {
            'match': [f'"{slot_id}"'],
            'value': 'match' if slot_id in matched_slots else 'no_match',
        }
        for slot_id in module_ids
    ]
    smoke_spec = {
        'name': f'strict_neuralese_fanin_{fam}',
        'program': 'trace-codebase',
        'depth': 2,
        'producers': ['inspect_module'],
        'relay': True,
        'typed_neuralese': True,
        'iterate': False,
        'functions': 3,
        'smoke': {
            'root': [['eval', {'code': smoke_root_code, 'finish': True}]],
            'children': {
                'inspect_module': {'$turns': [['eval', {'code': inspect_code, 'finish': True}]]},
                'judge_module_match': {'$match': judge_matches},
            },
        },
    }

    eff_split = split or _repo_split(repo_spec['unit'])
    episode_budget = max(48, 2 * (4 + len(module_ids) * 5))
    item_id = f'{repo_spec["name"]}:fanin:{fam}:{question["subkind"]}:{question["target"]}'

    case = make_case(
        source=SOURCE,
        family='strict_neuralese_fanin',
        shape=f'repo-fanin-{repo_spec["language"]}-{fam.replace("_", "-")}-m{len(module_ids)}',
        upstream=repo_spec['upstream'],
        upstream_id=item_id,
        upstream_split=eff_split,
        unit=repo_spec['unit'],
        groups=list(repo_spec['source_groups']),
        root_name='trace_codebase',
        args={
            'repo_id': 'string',
            'module_ids': 'string[]',
            'trace_kind': 'TraceKind',
            'query': 'string',
        },
        returns='FaninTraceResult',
        instruction='',
        inputs={
            'repo_id': repo_id,
            'module_ids': module_ids,
            'trace_kind': fam,
            'query': query,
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
        wrong=wrong,
        aliases=aliases,
        neuralese_room='inspect_module -> Neuralese<ModuleSummary>[] -> blind cross-file judge_module_match',
        revision=repo_spec['revision'],
        difficulty=f'modules-{len(module_ids)}',
        extra_semantics={
            'service_scopes': {'codebase': ['trace_codebase/inspect_module.nl']},
            'episode_model_calls': episode_budget,
        },
        split=eff_split,
        framing='neuralese-typed',
    )
    case['semantics']['files']['trace_codebase.nl'] = root_text
    case['source_groups'] = list(repo_spec['source_groups'])
    case['curriculum']['split_group'] = repo_spec['unit']
    case['curriculum']['named'] = 'required'
    case['curriculum']['external']['instruction_sha256'] = text_digest(root_text)[:16]
    case['curriculum']['external']['structure'] = smoke_spec
    case['curriculum']['external']['real_repo_tracing'] = {
        'repo': repo_spec['name'],
        'language': repo_spec['language'],
        'family': 'strict_neuralese_fanin',
        'underlying_family': fam,
        'subkind': question['subkind'],
        'target': question['target'],
        'bottleneck_mode': bottleneck_mode,
        'license': repo_spec['license'],
        'modules': [{'slot_id': s, 'path': p} for s, p, _ in slot_modules],
    }
    return case


# ------------------------------------------------------------------ held exclusion & driver

def filter_held_excluded(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> tuple[list[dict[str, Any]], set[str]]:
    """Remove any case overlapping `held_eval.training_exclusion_ids()`."""
    from natlang_neuralese.rl import held_eval

    excluded = set(held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo))
    kept = [c for c in cases if c['id'] not in excluded]
    return kept, excluded


def verify_zero_held_overlap(
    cases: list[dict[str, Any]],
    *,
    held_manifest: str | Path | None = None,
    extra: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> dict[str, Any]:
    """Fail-closed verification that zero emitted cases overlap `held_eval.training_exclusion_ids()`."""
    from natlang_neuralese.rl import held_eval

    manifests = held_eval.held_manifests(repo=repo)
    excluded = held_eval.training_exclusion_ids(cases, held_manifest=held_manifest, extra=extra, repo=repo)
    if excluded:
        sample = sorted(excluded)[:10]
        raise ValueError(
            f'real_repo_tracing cases overlap held_eval.training_exclusion_ids(): '
            f'{len(excluded)} cases (sample: {sample})'
        )
    return {
        'verified': True,
        'checked_cases': len(cases),
        'overlap_count': 0,
        'held_manifest_roles': [role for role, _ in manifests],
    }


def build_cases_for_repos(
    repos: Sequence[Mapping[str, Any]],
    *,
    families: Sequence[str] = FAMILIES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    per_repo_per_family: int = 12,
    seed: int = 20261204,
    enforce_held_exclusion: bool = True,
    held_manifest: str | Path | None = None,
    extra_held: tuple[str | Path, ...] = (),
    repo: str | Path | None = None,
) -> list[dict[str, Any]]:
    """Build verified `natlang.program/2` tracing & blind-parent fan-in cases across real repos."""
    _validate_bottleneck_mode(bottleneck_mode)
    for fam in families:
        if fam not in FAMILIES:
            raise ValueError(f'unknown family {fam!r}; expected one of {FAMILIES}')

    out: list[dict[str, Any]] = []
    for repo_spec in repos:
        rng = random.Random(f'{seed}|{repo_spec["name"]}')
        analysis = analyze_repo(
            repo_spec['files'],
            package_name=repo_spec['name'],
            language=repo_spec['language'],
        )
        questions = mine_tracing_questions(analysis, rng=rng)
        by_fam: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
        for q in questions:
            by_fam[q['family']].append(q)

        for fam in ('cross_file_callers', 'transitive_leaf_deps', 'state_mutation_sites'):
            if fam not in families:
                continue
            fam_qs = by_fam.get(fam, ())[:per_repo_per_family]
            peer_answers = [q['answer'] for q in fam_qs]
            for q in fam_qs:
                case = build_direct_tracing_case(repo_spec, q, peer_answers=peer_answers)
                if case is not None:
                    out.append(case)

        if 'strict_neuralese_fanin' in families:
            fanin_added = 0
            # Interleave underlying families so blind-parent fan-in covers callers, leaves, and mutations.
            interleaved: list[dict[str, Any]] = []
            buckets = [list(by_fam.get(f, ())) for f in ('cross_file_callers', 'transitive_leaf_deps', 'state_mutation_sites')]
            while any(buckets):
                for b in buckets:
                    if b:
                        interleaved.append(b.pop(0))
            for q in interleaved:
                if fanin_added >= per_repo_per_family:
                    break
                case = build_strict_neuralese_fanin_case(
                    repo_spec,
                    q,
                    bottleneck_mode=bottleneck_mode,
                )
                if case is not None:
                    out.append(case)
                    fanin_added += 1

    if enforce_held_exclusion:
        out, _ = filter_held_excluded(out, held_manifest=held_manifest, extra=extra_held, repo=repo)
    return out


def cases(
    *,
    families: str | Sequence[str] = FAMILIES,
    bottleneck_mode: str = DEFAULT_BOTTLENECK_MODE,
    max_packages: int = 20,
    per_repo_per_family: int = 10,
    seed: int = 20261204,
) -> list[dict[str, Any]]:
    """Registry entry point (`scripts/rl_tasks/build.py real-repo-tracing ...`)."""
    fam_list = tuple(f.strip() for f in families.split(',')) if isinstance(families, str) else tuple(families)
    repos = discover_permissive_python_packages(max_packages=int(max_packages))
    return build_cases_for_repos(
        repos,
        families=fam_list,
        bottleneck_mode=bottleneck_mode,
        per_repo_per_family=int(per_repo_per_family),
        seed=int(seed),
        enforce_held_exclusion=True,
    )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Build real-repo multi-file AST tracing & blind-parent Neuralese cases.')
    parser.add_argument('--out', required=True, help='Output directory for raw-cases.jsonl and summary.json')
    parser.add_argument('--families', default=','.join(FAMILIES), help='Comma-separated families')
    parser.add_argument('--bottleneck-mode', default=DEFAULT_BOTTLENECK_MODE, choices=BOTTLENECK_MODES)
    parser.add_argument('--max-packages', type=int, default=20)
    parser.add_argument('--per-repo-per-family', type=int, default=10)
    parser.add_argument('--seed', type=int, default=20261204)
    args = parser.parse_args(argv)

    built = cases(
        families=args.families,
        bottleneck_mode=args.bottleneck_mode,
        max_packages=args.max_packages,
        per_repo_per_family=args.per_repo_per_family,
        seed=args.seed,
    )
    overlap = verify_zero_held_overlap(built)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_write(out_dir / 'raw-cases.jsonl', built)
    summary = {
        'source': SOURCE,
        'cases': len(built),
        'by_family': dict(collections.Counter(c['curriculum']['external']['real_repo_tracing']['family'] for c in built)),
        'by_split': dict(collections.Counter(c['split'] for c in built)),
        'by_license': dict(collections.Counter(c['license'] for c in built)),
        'held_exclusion': overlap,
    }
    (out_dir / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
