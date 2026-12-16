/** One warm Pyodide interpreter over per-call mounts into Folder overlays. */
import { folderFS, folderView } from './python-folderfs.js';
import { PYTHON_NATLANG, PYTHON_POLICY } from './python-sources.js';
import { Folder } from './scoped-fs.js';
import { folderContents, pathsChangedSince } from './folder-changes.js';
import type { PythonWatchdog } from './python-watchdog.js';
import { evalMemoryLimitMb, memoryLimitMessage } from './eval-memory.js';
import { isPlainObject } from '../runtime/plain-object.js';
import { isNeuraleseRef } from './neuralese.js';
import { isNeuraleseHandleToken, NeuraleseHandleTable, readDeepNeuralese } from './neuralese-handles.js';

/** What a Python cell can reach: watchdog, `nl`, `call`, `read`, `iterateOn`, session Neuralese handles, and stdin/argv. */
export type PythonHost = {
  watchdog?: PythonWatchdog;
  nl?: (instructions: string, returns: string) => (...args: unknown[]) => Promise<unknown>;
  iterateOn?: (step: unknown, initial: unknown, ...fixed: unknown[]) => unknown;
  read?: (value: unknown) => Promise<unknown>;
  call?: (name: string, args: unknown[], kwargs?: Record<string, unknown>) => Promise<unknown>;
  neuraleseHandles?: NeuraleseHandleTable;
  stdin?: string;
  argv?: string[];
};
export type PythonResult = { value: unknown; stdout: string; stderr: string; changedPaths: string[]; removedPaths?: string[] };

const RUNNER = `
import ast as __ast, builtins as __builtins, inspect as __inspect
from natlang_policy import prepare as __prepare
async def __natlang_run(source, namespace):
    tree = __prepare(source)
    if tree.body and isinstance(tree.body[-1], __ast.Expr):
        last = tree.body[-1]
        tree.body[-1] = __ast.Assign(targets=[__ast.Name(id='__natlang_result__', ctx=__ast.Store())], value=last.value)
        __ast.fix_missing_locations(tree)
    code = __builtins.compile(tree, '<cell>', 'exec', flags=__ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
    try:
        answer = __builtins.eval(code, namespace)
        if __inspect.isawaitable(answer): await answer
    except KeyboardInterrupt:
        return {'__natlang_timeout__': True}
    return namespace.pop('__natlang_result__', None)
`;
let singleton: Promise<any> | undefined;
let currentHost: PythonHost | undefined;
let currentHandles: NeuraleseHandleTable | undefined;
let currentRefresh: (() => void) | undefined;
let awaitingChild = false;
let tail: Promise<void> = Promise.resolve();
const WIRE_HANDLE_KEY = '__natlang_neuralese_handle__';
const WIRE_TYPE_KEY = '__natlang_neuralese_type__';
/**
 * The memory bound of one cell (native/eval-memory.ts, the one setting): the interpreter's WASM memory may grow at
 * most this much while a cell runs. Growth past it is refused, so Python's allocation fails with MemoryError inside
 * the cell instead of the shared host growing until it is killed; cells run one at a time, so the bound is the cell's.
 */
let growthCap: number | undefined;
let capped = false;
let wasm: WebAssembly.Memory | undefined;
function boundMemoryGrowth(py: any): void {
  const memory: WebAssembly.Memory | undefined = py._module?.wasmMemory ?? py._module?.memory;
  if (!memory || typeof memory.grow !== 'function') throw new Error('Pyodide exposes no WASM memory to bound');
  wasm = memory;
  const grow = WebAssembly.Memory.prototype.grow;
  Object.defineProperty(memory, 'grow', { configurable: true, value: (pages: number) => {
    if (growthCap !== undefined && memory.buffer.byteLength + pages * 65536 > growthCap) {
      capped = true;
      throw new RangeError('natlang: the cell reached its memory limit');
    }
    return grow.call(memory, pages);
  } });
}
function toPythonWire(value: unknown, handles: NeuraleseHandleTable): unknown {
  if (isNeuraleseRef(value)) {
    return { [WIRE_HANDLE_KEY]: handles.register(value), [WIRE_TYPE_KEY]: value.$neuralese.type };
  }
  if (Array.isArray(value)) return value.map(item => toPythonWire(item, handles));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = toPythonWire(item, handles);
    return out;
  }
  return value;
}
function fromPython(value: any, handles?: NeuraleseHandleTable): unknown {
  if (handles && value && typeof value === 'object') {
    const directHandle = value[WIRE_HANDLE_KEY];
    if (typeof directHandle === 'string') return handles.resolve(directHandle);
  }
  if (value && typeof value.toJs === 'function') return fromPython(value.toJs({ dict_converter: Object.fromEntries }), handles);
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    const items = Array.from(value as unknown as ArrayLike<unknown>, item => fromPython(item, handles));
    return items.length === 1 ? items[0] : items;
  }
  if (Array.isArray(value)) return value.map(item => fromPython(item, handles));
  if (value instanceof Map) {
    if (handles && value.size === 1 && typeof value.get(WIRE_HANDLE_KEY) === 'string') {
      return handles.resolve(value.get(WIRE_HANDLE_KEY));
    }
    return Object.fromEntries([...value].map(([key, item]) => [String(key), fromPython(item, handles)]));
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (handles && keys.length === 1 && keys[0] === WIRE_HANDLE_KEY && typeof value[WIRE_HANDLE_KEY] === 'string') {
      return handles.resolve(value[WIRE_HANDLE_KEY]);
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fromPython(item, handles)]));
  }
  return value;
}
async function interpreter(): Promise<any> {
  singleton ??= (async () => {
    const { loadPyodide } = await import('pyodide');
    const node = typeof process !== 'undefined' && Boolean(process.versions?.node);
    const localAssets = node ? new URL('../../vendor/pyodide/', import.meta.url).href :
      new URL('../pyodide/', import.meta.url).href;
    // Pyodide caches packages under packageCacheDir, which defaults to packageBaseUrl; a file: URL there is
    // path-joined literally and creates a `file:/...` directory under the working directory.
    const py = await loadPyodide(node ? { packageBaseUrl: localAssets,
      packageCacheDir: decodeURIComponent(new URL(localAssets).pathname) } :
      { indexURL: localAssets, packageBaseUrl: localAssets });
    py.FS.writeFile('/lib/python3.14/site-packages/natlang_policy.py', PYTHON_POLICY);
    py.FS.writeFile('/lib/python3.14/site-packages/natlang.py', PYTHON_NATLANG);
    py.registerJsModule('_natlang_host', {
      nl: (instructions: string, returns: string) => {
        if (!currentHost?.nl) throw new Error('nl is unavailable outside a natlang Python call');
        return async (...args: unknown[]) => {
          const handles = currentHandles!;
          awaitingChild = true;
          try {
            return toPythonWire(
              await currentHost!.nl!(instructions, returns)(...args.map(arg => fromPython(arg, handles))),
              handles,
            );
          } finally { awaitingChild = false; currentRefresh?.(); }
        };
      },
      read: async (value: unknown) => {
        if (!currentHost?.read) throw new Error('read is unavailable outside a natlang Python call');
        const handles = currentHandles!;
        const converted = fromPython(value, handles);
        const target = typeof converted === 'string' && isNeuraleseHandleToken(converted.trim())
          ? handles.resolve(converted.trim())
          : converted;
        awaitingChild = true;
        try { return toPythonWire(await readDeepNeuralese(target, currentHost.read), handles); }
        finally { awaitingChild = false; currentRefresh?.(); }
      },
      resolve_handle: (token: string) => {
        const handles = currentHandles!;
        return toPythonWire(handles.resolve(String(token).trim()), handles);
      },
      call: async (name: string, args: unknown, kwargs: unknown) => {
        if (!currentHost?.call) throw new Error('call is unavailable outside a natlang Python call');
        const handles = currentHandles!;
        const jsArgs = fromPython(args, handles);
        const jsKwargs = fromPython(kwargs, handles);
        awaitingChild = true;
        try {
          return toPythonWire(
            await currentHost.call(
              String(name),
              Array.isArray(jsArgs) ? jsArgs : [],
              isPlainObject(jsKwargs) && Object.keys(jsKwargs).length ? jsKwargs : undefined,
            ),
            handles,
          );
        } finally { awaitingChild = false; currentRefresh?.(); }
      },
      iterate_on: (step: unknown, initial: unknown, ...fixed: unknown[]) => {
        if (!currentHost?.iterateOn) throw new Error('iterate_on is unavailable outside a natlang Python call');
        const handles = currentHandles!;
        const wrapFn = (fn: unknown) => async (...callArgs: unknown[]) => {
          const result = await (fn as (...a: unknown[]) => unknown)(...callArgs.map(arg => toPythonWire(arg, handles)));
          return fromPython(result, handles);
        };
        const raw = currentHost.iterateOn(
          wrapFn(step),
          fromPython(initial, handles),
          ...fixed.map(item => fromPython(item, handles)),
        ) as {
          withLimit?: (limit: unknown) => unknown;
          until: (done: unknown) => Promise<unknown>;
        };
        const wrapIter = (it: typeof raw): unknown => ({
          ...(typeof it.withLimit === 'function' ? {
            withLimit: (limit: unknown) => wrapIter(it.withLimit!(fromPython(limit, handles)) as typeof raw),
          } : {}),
          until: async (done: unknown) => toPythonWire(await it.until(wrapFn(done)), handles),
        });
        return wrapIter(raw);
      },
    });
    py.runPython(RUNNER);
    boundMemoryGrowth(py);
    return py;
  })();
  return singleton;
}

/** Run a policy-checked cell. Calls share an interpreter but keep separate folders and Python globals. */
export async function runFolderPython(folder: Folder, source: string, host: PythonHost = {}, timeoutMs = 30_000,
    /** The directory the cell starts in: absolute under /workspace, or relative to it (default /workspace). */
    cwd = ''): Promise<PythonResult> {
  if (awaitingChild) throw new Error('a Python child cannot reenter the shared interpreter while its parent awaits nl');
  const previous = tail;
  let unlock!: () => void;
  tail = new Promise<void>(resolve => { unlock = resolve; });
  await previous;
  let py: any;
  const before = folderContents(folder);
  // The folder is /workspace, as in the shell: `os.getcwd()` and tracebacks show a path the model can use with bash too.
  const mount = '/workspace';
  // Raw writes, not line batches: a last line without a newline is still output. One trailing newline is dropped, as the
  // line-batched handlers dropped each line's, so ordinary output keeps its shape.
  const stdout: string[] = [], stderr: string[] = [];
  const sink = (parts: string[]) => { const decoder = new TextDecoder(); return { write: (bytes: Uint8Array) => { parts.push(decoder.decode(bytes, { stream: true })); return bytes.length; } }; };
  const collected = (parts: string[]) => parts.join('').replace(/\n$/, '');
  let watchdog: { terminate(): Promise<unknown> | unknown } | undefined;
  const handles = host.neuraleseHandles ?? new NeuraleseHandleTable();
  try {
    py = await interpreter();
    py.setStdout(sink(stdout));
    py.setStderr(sink(stderr));
    currentHost = host;
    currentHandles = handles;
    await py.loadPackagesFromImports(source, { messageCallback: () => {} });
    const adapter = folderFS(py, folderView(folder));
    currentRefresh = adapter.refresh;
    try { py.FS.rmdir(mount); } catch { /* absent */ }
    py.FS.mkdir(mount);
    py.FS.mount(adapter, {}, mount);
    const start = `${mount}/${cwd.replace(/^\/workspace(?:\/|$)/, '').replace(/^\/+|\/+$/g, '')}`.replace(/\/$/, '');
    try { py.FS.chdir(start); } catch { py.FS.chdir(mount); }
    py.globals.set('__natlang_stdin_text__', host.stdin ?? '');
    py.globals.set('__natlang_argv_list__', host.argv ?? ['<cell>']);
    py.runPython('import io as __io, sys as __sys\n__sys.stdin = __io.StringIO(__natlang_stdin_text__)\n__sys.argv = list(__natlang_argv_list__)');
    const namespace = py.runPython('import natlang_policy; natlang_policy.fresh_namespace()');
    namespace.set('__natlang_source', source);
    namespace.set('__natlang_run', py.globals.get('__natlang_run'));
    if (typeof SharedArrayBuffer !== 'undefined') {
      const buffer = new SharedArrayBuffer(4);
      py.setInterruptBuffer(new Int32Array(buffer));
      watchdog = host.watchdog?.(buffer, timeoutMs);
    }
    let value: any;
    const limitMb = evalMemoryLimitMb();
    capped = false;
    growthCap = limitMb ? wasm!.buffer.byteLength + limitMb * 1024 * 1024 : undefined;
    try {
      try { value = await py.runPythonAsync('await __natlang_run(__natlang_source, globals())', { globals: namespace }); }
      // A last line written without a newline (sys.stdout.write, print(..., end='')) belongs to this cell's output,
      // not the next cell's: the line-batched handlers only see it once the streams are flushed.
      finally { py.runPython('import io as __io, sys as __sys\n__sys.stdout.flush()\n__sys.stderr.flush()\n__sys.stdin = __io.StringIO("")\n__sys.argv = ["<cell>"]'); }
      const openWriter = py.FS.streams.find((stream: any) => stream?.path?.startsWith(`${mount}/`) && (stream.flags & 3) !== 0);
      if (openWriter) throw new Error(`close the Python file or sqlite connection before leaving the cell: ${openWriter.path}`);
    }
    catch (error) {
      if (String(error).includes('KeyboardInterrupt')) throw new Error(`Python timed out after ${timeoutMs} ms`);
      if (capped) throw new Error(memoryLimitMessage('python', 'python run', limitMb));
      throw error;
    }
    finally { growthCap = undefined; namespace.destroy(); }
    const converted = fromPython(value, handles);
    if (converted && typeof converted === 'object' && (converted as Record<string, unknown>).__natlang_timeout__)
      throw new Error(`Python timed out after ${timeoutMs} ms`);
    return { value: converted, stdout: collected(stdout), stderr: collected(stderr), ...pathsChangedSince(folder, before) };
  } finally {
    currentHost = undefined;
    currentHandles = undefined;
    currentRefresh = undefined;
    if (py) {
      py.FS.chdir('/');
      try { py.FS.unmount(mount); py.FS.rmdir(mount); } catch { /* cleanup after a failed mount */ }
    }
    if (watchdog) await watchdog.terminate();
    unlock();
  }
}
