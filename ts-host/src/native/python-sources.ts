/** Vendored policy and Python natlang facade from the verified spike. */
export const PYTHON_POLICY = "\"\"\"Spike: natlang's code policy for Python. Source is checked and lowered before it runs:\n- no `while`, no function that calls itself (directly or through another in the same module);\n- no exec/eval/compile/__import__/importlib, and no modules that reach the host or load code around the policy;\n- every `for` and comprehension iterates through __natlang_finite: concrete collections pass, anything else is taken\n  up to a cap and raises beyond it;\n- endless itertools iterators and iter(callable, sentinel) are Python generators, so the timeout can stop C code that\n  drains them.\nLocal modules imported from the folder get the same treatment through an import hook.\"\"\"\nimport ast, builtins, importlib.abc, importlib.util, itertools, sys\n\nCAP = 100_000\nFORBIDDEN_CALLS = {'exec', 'eval', 'compile', '__import__', 'breakpoint'}\n# Modules that reach the host or load code around the policy. Network is not among the reasons: it follows the\n# runtime's network setting, as fetch in eval does.\nFORBIDDEN_MODULES = {'js', 'pyodide_js', 'pyodide.ffi', 'micropip', 'importlib', 'ctypes'}\nCONCRETE = (list, tuple, str, bytes, bytearray, dict, set, frozenset, range, type({}.keys()), type({}.values()), type({}.items()))\n\nclass PolicyError(SyntaxError): pass\n\ndef finite(iterable):\n    if isinstance(iterable, CONCRETE) or type(iterable).__module__.split('.')[0] in ('numpy', 'pandas'):\n        return iterable\n    items = list(itertools.islice(iterable, CAP + 1))\n    if len(items) > CAP:\n        raise RuntimeError(f'this loop would take more than {CAP} items from a {type(iterable).__name__}; '\n                           'repeat an open-ended process with iterate_on(step, initial).until(done)')\n    return items\n\ndef check(tree, filename):\n    problems = []\n    report = (lambda node, message: problems.append(f'{filename}:{node.lineno}: {message}'))\n    calls = {}                                  # function name -> names it calls\n    class Visitor(ast.NodeVisitor):\n        def __init__(self): self.function = []\n        def visit_While(self, node): report(node, '`while` loops are not allowed; use `for` over a collection, or iterate_on(step, initial).until(done) for an open-ended process')\n        def visit_FunctionDef(self, node):\n            self.function.append(node.name); calls.setdefault(node.name, set()); self.generic_visit(node); self.function.pop()\n        visit_AsyncFunctionDef = visit_FunctionDef\n        def visit_Call(self, node):\n            if isinstance(node.func, ast.Name):\n                if node.func.id in FORBIDDEN_CALLS: report(node, f'`{node.func.id}` is not allowed')\n                if self.function: calls[self.function[-1]].add(node.func.id)\n            self.generic_visit(node)\n        def visit_Import(self, node):\n            for alias in node.names: self.module(node, alias.name)\n        def visit_ImportFrom(self, node): self.module(node, node.module or '')\n        def module(self, node, name):\n            if any(name == m or name.startswith(m + '.') for m in FORBIDDEN_MODULES): report(node, f'module `{name}` is not available')\n    Visitor().visit(tree)\n    # Recursion: a cycle in the call graph among this module's functions.\n    def reaches(start, target, seen):\n        return any(callee == target or (callee in calls and callee not in seen and reaches(callee, target, seen | {callee})) for callee in calls.get(start, ()))\n    for name in calls:\n        if reaches(name, name, {name}):\n            problems.append(f'{filename}: `{name}` calls itself; recursion is not allowed, use a loop over a work list')\n    if problems: raise PolicyError('\\n'.join(problems))\n\nclass Lower(ast.NodeTransformer):\n    def wrap(self, node): return ast.Call(ast.Name('__natlang_finite', ast.Load()), [node], [])\n    def visit_For(self, node): self.generic_visit(node); node.iter = self.wrap(node.iter); return node\n    visit_AsyncFor = visit_For\n    def visit_comprehension(self, node): self.generic_visit(node); node.iter = self.wrap(node.iter); return node\n\ndef prepare(source, filename='<cell>'):\n    tree = ast.parse(source, filename)\n    check(tree, filename)\n    return ast.fix_missing_locations(Lower().visit(tree))\n\nclass LocalModules(importlib.abc.MetaPathFinder, importlib.abc.Loader):\n    \"\"\"Modules found under the working folder are checked and lowered like cells.\"\"\"\n    def __init__(self, root): self.root = root\n    def find_spec(self, name, path, target=None):\n        import os\n        candidate = os.path.join(self.root, *name.split('.')) + '.py'\n        return importlib.util.spec_from_file_location(name, candidate, loader=self) if os.path.exists(candidate) else None\n    def create_module(self, spec): return None\n    def exec_module(self, module):\n        module.__dict__.update(__builtins__=USER_BUILTINS, __natlang_finite=finite)\n        _exec(_compile(prepare(open(module.__spec__.origin).read(), module.__spec__.origin), module.__spec__.origin, 'exec'), module.__dict__)\n\n# The policy binds user code only: library code (the standard library, pandas) keeps the real builtins, which it uses\n# (dataclasses runs exec, for one), and Pyodide's own modules stay importable for the libraries that need them.\n_exec, _compile = builtins.exec, builtins.compile\n\n# Endless iterators written in C can be drained by C code without running a line of Python (sum(itertools.count()),\n# any(itertools.repeat(0))), so the timeout's interrupt, which Python checks between instructions, never arrives and\n# the interpreter hangs. User code gets the same iterators as Python generators, which the timeout stops.\ndef _count(start=0, step=1):\n    while True:\n        yield start\n        start += step\n\ndef _cycle(iterable):\n    saved = []\n    for item in iterable:\n        yield item\n        saved.append(item)\n    while saved:\n        for item in saved: yield item\n\ndef _repeat(object, times=None):\n    if times is not None: return itertools.repeat(object, times)\n    return _forever(object)\n\ndef _forever(item):\n    while True: yield item\n\ndef _until(call, sentinel):\n    while True:\n        value = call()\n        if value == sentinel: return\n        yield value\n\ndef _iter(source, *sentinel):\n    if not sentinel: return builtins.iter(source)\n    if not callable(source): raise TypeError('iter(v, w): v must be callable')\n    return _until(source, *sentinel)\n\nUSER_ITERTOOLS = type(itertools)('itertools', itertools.__doc__)\nUSER_ITERTOOLS.__dict__.update({name: value for name, value in itertools.__dict__.items() if not name.startswith('__')},\n                               count=_count, cycle=_cycle, repeat=_repeat)\n\ndef _import(name, globals=None, locals=None, fromlist=(), level=0):\n    module = builtins.__import__(name, globals, locals, fromlist, level)\n    return USER_ITERTOOLS if module is itertools else module\n\nUSER_BUILTINS = {name: value for name, value in builtins.__dict__.items() if name not in FORBIDDEN_CALLS - {'__import__'}}\nUSER_BUILTINS.update(__import__=_import, iter=_iter)\n\ndef fresh_namespace():\n    return {'__builtins__': USER_BUILTINS, '__natlang_finite': finite}\n\ndef install(root):\n    sys.meta_path.insert(0, LocalModules(root))\n\ndef run_cell(source, namespace):\n    _exec(_compile(prepare(source), '<cell>', 'exec'), namespace)\n";
export const PYTHON_NATLANG = `"""The natlang module for Python.

nl, call, read, iterate_on, Neuralese, NeuraleseRef, and from_handle share the host runtime's
type system and session Neuralese handle registry with eval and bash. wait() runs any natlang
awaitable synchronously (for example inside pandas.Series.apply) through Pyodide's JSPI.
"""
import dataclasses, inspect, types, typing
from pyodide.ffi import JsProxy, create_proxy, run_sync
import _natlang_host as host

_T = typing.TypeVar('_T')

class Neuralese(typing.Generic[_T]):
    """Type annotation for an opaque Neuralese soft value: Neuralese[str], Neuralese[MyRecord], etc."""
    pass

class NeuraleseRef:
    """Opaque session handle to a Neuralese soft value. Pass it to nl[...], call(...), read(...), or str() to pipe."""
    __slots__ = ('_handle', '_type')
    def __init__(self, handle: str, value_type: str = 'Neuralese<unknown>'):
        object.__setattr__(self, '_handle', handle)
        object.__setattr__(self, '_type', value_type)
    @property
    def handle(self) -> str:
        return self._handle
    @property
    def type(self) -> str:
        return self._type
    @property
    def __natlang_neuralese_handle__(self) -> str:
        return self._handle
    def __str__(self) -> str:
        return self._handle
    def __repr__(self) -> str:
        return f'NeuraleseRef({self._handle!r}, type={self._type!r})'
    def __eq__(self, other) -> bool:
        return isinstance(other, NeuraleseRef) and self._handle == other._handle
    def __hash__(self) -> int:
        return hash(self._handle)
    def __setattr__(self, name, value):
        raise AttributeError('NeuraleseRef is immutable and opaque; pass it to nl[...] or await read(ref)')

def _from_host(value):
    if isinstance(value, JsProxy):
        value = value.to_py()
    if isinstance(value, dict):
        if len(value) == 2 and '__natlang_neuralese_handle__' in value and '__natlang_neuralese_type__' in value:
            return NeuraleseRef(value['__natlang_neuralese_handle__'], value['__natlang_neuralese_type__'])
        return {k: _from_host(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_from_host(v) for v in value]
    return value

def _to_host(value):
    if isinstance(value, NeuraleseRef):
        return {'__natlang_neuralese_handle__': value._handle}
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: _to_host(getattr(value, f.name)) for f in dataclasses.fields(value)}
    if isinstance(value, dict):
        return {k: _to_host(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_to_host(v) for v in value]
    return value

def _type_hints(t):
    try:
        return typing.get_type_hints(t)
    except Exception:
        return getattr(t, '__annotations__', {})

def type_text(t) -> str:
    """A Python annotation as natlang type text."""
    origin, args = typing.get_origin(t), typing.get_args(t)
    if t is Neuralese: return 'Neuralese<unknown>'
    if origin is Neuralese:
        if args and (args[0] is Neuralese or typing.get_origin(args[0]) is Neuralese):
            raise TypeError('Neuralese[Neuralese[...]] is not a valid natlang type')
        return f'Neuralese<{type_text(args[0]) if args else "unknown"}>'
    if t is bool: return 'boolean'
    if t in (int, float): return 'number'
    if t is str: return 'string'
    if t is type(None): return 'null'
    if t is typing.Any or t is None: return 'unknown'
    if origin is typing.Literal: return ' | '.join(repr(a).replace("'", '"') for a in args)
    if origin in (typing.Union, types.UnionType): return ' | '.join(type_text(a) for a in args)
    if origin in (list, tuple): return f'{type_text(args[0]) if args else "unknown"}[]'
    if t in (list, tuple): return 'unknown[]'
    if origin is dict: return f'Record<string, {type_text(args[1]) if len(args) > 1 else "unknown"}>'
    if t is dict: return 'Record<string, unknown>'
    if dataclasses.is_dataclass(t) or typing.is_typeddict(t):
        hints = _type_hints(t)
        return '{ ' + ', '.join(f'{k}: {type_text(v)}' for k, v in hints.items()) + ' }'
    raise TypeError(f'{t!r} has no natlang type')

class _HostCall:
    """Awaitable returned by nl, read, and call. Works with both \`await\` and synchronous \`wait(...)\`."""
    __slots__ = ('_promise',)
    def __init__(self, promise):
        self._promise = promise
    def __await__(self):
        result = yield from self._promise.__await__()
        return _from_host(result)

class _Nl:
    """nl("instructions") is an open-result function; nl[T]("instructions") returns T."""
    def __init__(self, returns='unknown'): self.returns = returns
    def __getitem__(self, t): return _Nl(type_text(t))
    def __call__(self, instructions):
        fn = host.nl(instructions, self.returns)
        def _invoke(*args):
            return _HostCall(fn(*(_to_host(a) for a in args)))
        return _invoke

nl = _Nl()

def read(value):
    """Decode a NeuraleseRef (or session handle string) into its concrete Python value; idempotent on ordinary values."""
    return _HostCall(host.read(_to_host(value)))

def from_handle(token: str) -> NeuraleseRef:
    """Resolve a session Neuralese handle token (e.g. '@nlref:1' from bash stdin or a file) into a NeuraleseRef."""
    if isinstance(token, NeuraleseRef):
        return token
    if not isinstance(token, str):
        raise TypeError('from_handle expects a handle string such as "@nlref:1"')
    return _from_host(host.resolve_handle(token.strip()))

def call(name: str, *args, **kwargs):
    """Call a named .nl or helper function in this folder or codebase."""
    return _HostCall(host.call(name, [_to_host(a) for a in args], {k: _to_host(v) for k, v in kwargs.items()}))

def wait(awaitable):
    """Run an nl, read, or call awaitable from synchronous code, such as a function pandas applies."""
    target = awaitable._promise if isinstance(awaitable, _HostCall) else awaitable
    try:
        return _from_host(run_sync(target))
    except RuntimeError as err:
        if 'stack switching' in str(err).lower() or 'jspi' in str(err).lower():
            raise RuntimeError(
                'wait() requires WebAssembly JSPI in this runtime; use await in async Python code, '
                'or run Node with --experimental-wasm-jspi.'
            ) from err
        raise

def _wrap_callback(fn):
    def wrapped(*args):
        result = fn(*(_from_host(a) for a in args))
        if inspect.isawaitable(result):
            async def _await():
                return _to_host(await result)
            return _await()
        return _to_host(result)
    return wrapped

class _Iteration:
    """The host's iterateOn with a Python step: its progress reviews, limits and trace are the same as in eval. The
    step and the stopping check are lent to the host for the whole run (a plain Python callable passed to JavaScript
    lives only for the duration of the call), and released when it ends."""
    def __init__(self, step, initial, fixed, limit=None):
        self.step, self.initial, self.fixed, self._limit = step, initial, fixed, limit
    def with_limit(self, max_steps=None, *, maxSteps=None):
        limit = max_steps if max_steps is not None else maxSteps
        return _Iteration(self.step, self.initial, self.fixed, limit)
    async def until(self, done):
        step, check = create_proxy(_wrap_callback(self.step)), create_proxy(_wrap_callback(done))
        try:
            it = host.iterate_on(step, _to_host(self.initial), *(_to_host(x) for x in self.fixed))
            if self._limit is not None:
                it = it.withLimit({'maxSteps': self._limit})
            return _from_host(await it.until(check))
        finally:
            step.destroy(); check.destroy()

def iterate_on(step, initial, *fixed): return _Iteration(step, initial, fixed)
`;
