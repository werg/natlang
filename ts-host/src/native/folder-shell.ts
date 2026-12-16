/** Bash over the same Folder overlay used by file tools and reducers. */
import { Bash, InMemoryFs, MountableFs, defineCommand, getCommandNames,
  type IFileSystem, type FsStat, type FileContent, type BufferEncoding,
  type RmOptions, type CpOptions, type MkdirOptions } from 'just-bash';
import { Folder } from './scoped-fs.js';
import { folderContents, pathsChangedSince } from './folder-changes.js';
import { runFolderPython, type PythonHost } from './folder-python.js';
import { executeNatlangAsk, executeNatlangCall, executeNatlangRead, parseAskArgs, parseReadArgs,
  type AskHost, type CallHost, type ReadHost } from './natlang-command.js';
import { dehydrateHandles, NeuraleseHandleTable } from './neuralese-handles.js';
import { evalMemoryLimitMb, memoryLimitMessage } from './eval-memory.js';

const ROOT = '/workspace';
const BINARIES = new Set(getCommandNames());
for (const name of ['python', 'python3', 'sqlite3', 'changes', 'natlang']) BINARIES.add(name);
const builtin = (path: string) => /^\/(?:usr\/)?bin\/[^/]+$/.test(path) && BINARIES.has(path.split('/').at(-1)!);
const PINNED_TIME = new Date('2026-01-01T00:00:00.000Z');
const asBytes = (value: FileContent) => typeof value === 'string' ? new TextEncoder().encode(value) : value;
const decodeStdin = (value: unknown) => new TextDecoder().decode(Uint8Array.from(value as string, char => char.charCodeAt(0)));

/** A lazy filesystem adapter: stat and directory traversal use metadata, not file contents. */
/**
 * Directories made by mkdir that hold no file yet. A Folder knows directories only through their files, so these are
 * kept per Folder: `mkdir -p filed` in one bash call and `mv a.md filed/` in the next must work as in a real shell.
 */
const EMPTY_DIRS = new WeakMap<Folder, Set<string>>();

export class FolderFs implements IFileSystem {
  private readonly emptyDirs: Set<string>;
  /** Net bytes this shell's writes added to the folder, against `writeBudget` (the memory bound of one bash command). */
  private grown = 0;
  /** `writeBudget`: bytes one bash command may add to the folder (it lives in this process's memory); absent: unbounded. */
  constructor(readonly folder: Folder, private readonly writeBudget?: { bytes: number; message: string }) {
    let dirs = EMPTY_DIRS.get(folder);
    if (!dirs) EMPTY_DIRS.set(folder, dirs = new Set());
    this.emptyDirs = dirs;
  }
  resolvePath(base: string, path: string): string {
    const full = path.startsWith('/') ? path : `${base}/${path}`;
    const parts: string[] = [];
    for (const part of full.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop(); else parts.push(part);
    }
    const resolved = `/${parts.join('/')}`;
    return resolved;
  }
  private relative(path: string): string {
    const resolved = this.resolvePath(ROOT, path);
    if (resolved !== ROOT && !resolved.startsWith(`${ROOT}/`))
      throw new RangeError(`path escapes folder root ${ROOT}: ${path}`);
    return resolved.slice(ROOT.length).replace(/^\//, '');
  }
  private kind(path: string): 'file' | 'directory' | null {
    if (builtin(path)) return 'file';
    if (path === '/bin' || path === '/usr' || path === '/usr/bin') return 'directory';
    // Nothing exists outside the folder: an unknown command looked up on PATH is "not found", not an escape.
    const resolved = this.resolvePath(ROOT, path);
    if (resolved !== ROOT && !resolved.startsWith(`${ROOT}/`)) return null;
    const relative = this.relative(path);
    return this.folder.isFile(relative) ? 'file' : this.folder.isFolder(relative) || this.emptyDirs.has(relative) ? 'directory' : null;
  }
  async readFileBuffer(path: string): Promise<Uint8Array> { return builtin(path) ? new Uint8Array() : this.folder.readBytesSync(this.relative(path)); }
  async readFile(path: string, options?: { encoding?: BufferEncoding | null } | BufferEncoding): Promise<string> {
    const encoding = typeof options === 'string' ? options : options?.encoding ?? 'utf8';
    const data = await this.readFileBuffer(path);
    if (encoding === 'binary' || encoding === 'latin1') return Array.from(data, byte => String.fromCharCode(byte)).join('');
    if (encoding === 'hex') return Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('');
    if (encoding === 'base64') return btoa(Array.from(data, byte => String.fromCharCode(byte)).join(''));
    return new TextDecoder(encoding === 'ascii' ? 'ascii' : 'utf-8').decode(data);
  }
  async writeFile(path: string, content: FileContent, _options?: { encoding?: BufferEncoding } | BufferEncoding): Promise<void> {
    const relative = this.relative(path), data = asBytes(content);
    if (this.writeBudget) {
      const growth = data.length - (this.folder.isFile(relative) ? (await this.folder.stat(relative)).bytes : 0);
      if (this.grown + growth > this.writeBudget.bytes) throw new Error(this.writeBudget.message);
      this.grown += growth;
    }
    this.folder.writeBytes(relative, data);
  }
  async appendFile(path: string, content: FileContent, options?: { encoding?: BufferEncoding } | BufferEncoding): Promise<void> {
    const old = await this.exists(path) ? await this.readFileBuffer(path) : new Uint8Array();
    const next = asBytes(content), joined = new Uint8Array(old.length + next.length);
    joined.set(old); joined.set(next, old.length);
    await this.writeFile(path, joined, options);
  }
  async exists(path: string): Promise<boolean> { return this.kind(path) !== null; }
  async stat(path: string): Promise<FsStat> {
    const kind = this.kind(path);
    if (!kind) throw new Error(`ENOENT: ${path}`);
    const resolved = this.resolvePath(ROOT, path);
    const size = kind === 'file' && !builtin(path) ? (await this.folder.stat(this.relative(path))).bytes : 0;
    let hash = 2166136261;
    for (let index = 0; index < resolved.length; index++) {
      hash ^= resolved.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    const ino = (hash >>> 0) + 1;
    return { isFile: kind === 'file', isDirectory: kind === 'directory', isSymbolicLink: false,
      mode: kind === 'file' ? 0o100644 : 0o40755, size, mtime: PINNED_TIME, dev: 1, ino, identity: resolved };
  }
  async lstat(path: string): Promise<FsStat> { return this.stat(path); }
  async mkdir(path: string, options?: MkdirOptions): Promise<void> {
    const relative = this.relative(path);
    if (this.kind(path)) { if (options?.recursive) return; throw new Error(`EEXIST: ${path}`); }
    const parts = relative.split('/');
    if (!options?.recursive && parts.length > 1 && !this.kind(`${ROOT}/${parts.slice(0, -1).join('/')}`))
      throw new Error(`ENOENT: parent of ${path}`);
    for (let i = 1; i <= parts.length; i++) this.emptyDirs.add(parts.slice(0, i).join('/'));
  }
  async readdir(path: string): Promise<string[]> {
    if (this.kind(path) !== 'directory') throw new Error(`ENOTDIR: ${path}`);
    const relative = this.relative(path), prefix = relative ? `${relative}/` : '';
    const children = new Set(this.folder.list(relative).map(entry => entry.path.slice(prefix.length)));
    for (const dir of this.emptyDirs) if (dir.startsWith(prefix) && !dir.slice(prefix.length).includes('/'))
      children.add(dir.slice(prefix.length));
    return [...children].sort();
  }
  async readdirWithFileTypes(path: string) {
    const names = await this.readdir(path);
    return names.map(name => ({ name, isFile: this.kind(`${path}/${name}`) === 'file',
      isDirectory: this.kind(`${path}/${name}`) === 'directory', isSymbolicLink: false }));
  }
  async rm(path: string, options?: RmOptions): Promise<void> {
    const kind = this.kind(path), relative = this.relative(path);
    if (!kind) { if (options?.force) return; throw new Error(`ENOENT: ${path}`); }
    if (kind === 'directory' && !options?.recursive && (await this.readdir(path)).length)
      throw new Error(`ENOTEMPTY: ${path}`);
    if (this.folder.isFile(relative) || this.folder.isFolder(relative) && relative) this.folder.remove(relative);
    for (const dir of [...this.emptyDirs]) if (dir === relative || dir.startsWith(`${relative}/`)) this.emptyDirs.delete(dir);
  }
  async cp(src: string, dest: string, options?: CpOptions): Promise<void> {
    if (this.kind(src) === 'directory') {
      if (!options?.recursive) throw new Error('cp: directory needs -r');
      await this.mkdir(dest, { recursive: true });
      for (const name of await this.readdir(src)) await this.cp(`${src}/${name}`, `${dest}/${name}`, options);
    } else await this.writeFile(dest, await this.readFileBuffer(src));
  }
  async mv(src: string, dest: string): Promise<void> {
    const from = this.relative(src), to = this.relative(dest);
    if (this.kind(dest) === 'file') await this.rm(dest);
    if (this.folder.isFile(from) || this.folder.isFolder(from)) this.folder.move(from, to);
    for (const dir of [...this.emptyDirs]) if (dir === from || dir.startsWith(`${from}/`)) {
      this.emptyDirs.delete(dir); this.emptyDirs.add(`${to}${dir.slice(from.length)}`);
    }
  }
  getAllPaths(): string[] { return [ROOT, ...this.folder.listFiles().map(entry => `${ROOT}/${entry.path}`),
    ...this.folder.listFolders().map(entry => `${ROOT}/${entry.path}`), ...[...this.emptyDirs].map(path => `${ROOT}/${path}`)]; }
  async chmod(path: string): Promise<void> { if (!await this.exists(path)) throw new Error(`ENOENT: ${path}`); }
  async symlink(): Promise<void> { throw new Error('symlinks are not supported in folder bash'); }
  async link(): Promise<void> { throw new Error('hard links are not supported in folder bash'); }
  async readlink(): Promise<string> { throw new Error('not a symlink'); }
  async realpath(path: string): Promise<string> { if (!await this.exists(path)) throw new Error(`ENOENT: ${path}`); return this.resolvePath(ROOT, path); }
  async utimes(path: string): Promise<void> { if (!await this.exists(path)) throw new Error(`ENOENT: ${path}`); }
}

/**
 * The device files a shell script expects. `/dev/null` and `/dev/zero` read as empty and discard what is written to them
 * (a script's `2>/dev/null` and `> /dev/null` must work, and must not leave a file behind); `/dev/stdin`, `/dev/stdout`
 * and `/dev/stderr` are handled by the shell itself.
 */
class DeviceFs extends InMemoryFs {
  private static readonly SINKS = new Set(['/null', '/zero']);
  constructor() { super({ '/null': '', '/zero': '', '/stdin': '', '/stdout': '', '/stderr': '' }); }
  override async writeFile(path: string, content: FileContent, options?: { encoding?: BufferEncoding } | BufferEncoding): Promise<void> {
    if (!DeviceFs.SINKS.has(this.resolvePath('/', path))) await super.writeFile(path, content, options);
  }
  override async appendFile(path: string, content: FileContent, options?: { encoding?: BufferEncoding } | BufferEncoding): Promise<void> {
    if (!DeviceFs.SINKS.has(this.resolvePath('/', path))) await super.appendFile(path, content, options);
  }
}

/**
 * The memory bound of one bash command (native/eval-memory.ts, the one setting): the shell runs in this process, so its
 * strings, pipes, inputs and outputs (just-bash's byte limits), the files it writes to the folder and to `/tmp` are each
 * held to the bound. Undefined: unbounded (just-bash's own defaults).
 */
function bashMemory(): { bytes: number; message: string } | undefined {
  const limitMb = evalMemoryLimitMb();
  return limitMb ? { bytes: Math.floor(limitMb * 1024 * 1024), message: memoryLimitMessage('bash', 'bash command', limitMb) } : undefined;
}
function memoryLimits(memory: { bytes: number } | undefined) {
  if (!memory) return {};
  const bytes = memory.bytes, small = Math.min(bytes, 64 * 1024 * 1024);
  return { maxLiveBytes: bytes, maxInputBytes: bytes, maxOutputSize: bytes, maxFileSystemBytes: bytes, maxDatabaseBytes: bytes,
    maxDatabaseResultBytes: bytes, maxArchiveBytes: bytes, maxArchiveCompressedBytes: bytes, maxArchiveEntryBytes: bytes,
    maxStringLength: small, maxHeredocSize: small };
}

/** The folder, with `/dev` and a scratch `/tmp` (kept in memory for this shell, never part of the folder's changes). */
function shellFs(folder: Folder, memory?: { bytes: number; message: string }): IFileSystem {
  return new MountableFs({ base: new FolderFs(folder, memory), mounts: [
    { mountPoint: '/dev', filesystem: new DeviceFs() },
    { mountPoint: '/tmp', filesystem: new InMemoryFs({}, memory ? { maxTotalBytes: memory.bytes } : {}) }] });
}

/** Refuse open-ended shell loops and function recursion before any command runs. */
export function checkBashPolicy(command: string): void {
  checkBashAst(new Bash().transform(command).ast);
}
type WordPart = { type: string; value?: string; parts?: WordPart[] };
/** The text of a shell word written without expansions (plain, single- or double-quoted), else undefined. */
function staticWord(word: { parts?: WordPart[] } | undefined): string | undefined {
  const text = (parts: WordPart[] | undefined): string | undefined => {
    if (!parts) return undefined;
    let out = '';
    for (const part of parts) {
      if (part.type === 'Literal' || part.type === 'SingleQuoted') out += part.value ?? '';
      else if (part.type === 'DoubleQuoted') { const inner = text(part.parts); if (inner === undefined) return undefined; out += inner; }
      else return undefined;
    }
    return out;
  };
  return text(word?.parts);
}
/**
 * `bash -c 'script'` and `sh -c 'script'` run a literal script in the same shell, so the script is checked by the same
 * policy and allowed. Returns false for any other form of bash/sh, which could run code the policy never saw.
 */
function checkNestedShell(node: Record<string, unknown>): boolean {
  const args = node.args as Array<{ parts?: WordPart[] }> | undefined;
  const flag = staticWord(args?.[0]);
  if (!flag || !/^-[a-z]*c[a-z]*$/.test(flag)) return false;
  const script = staticWord(args?.[1]);
  if (script === undefined) return false;
  checkBashAst(new Bash().transform(script).ast);
  return true;
}
function checkBashAst(tree: unknown): void {
  const calls = new Map<string, Set<string>>();
  const visit = (value: unknown, current?: string): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(item => visit(item, current)); return; }
    const node = value as Record<string, unknown>;
    if (['While', 'Until', 'CStyleFor'].includes(String(node.type)))
      throw new SyntaxError(`${node.type} loops are not allowed; use for x in a finite list or iterateOn`);
    if (node.type === 'FunctionDef') { const name = String(node.name); calls.set(name, new Set()); visit(node.body, name); return; }
    if (node.type === 'SimpleCommand') {
      const parts = (node.name as { parts?: Array<{ type: string; value?: string }> } | null)?.parts;
      const name = parts?.every(part => part.type === 'Literal') ? parts.map(part => part.value).join('') : undefined;
      if (name && (name === 'bash' || name === 'sh') && checkNestedShell(node)) return;
      if (name && ['source', '.', 'eval', 'bash', 'sh'].includes(name))
        throw new SyntaxError(name === 'bash' || name === 'sh' ?
          `${name} runs only a literal script here, as ${name} -c '...'; or write the commands directly` :
          `${name} cannot bypass the bash policy; use commands directly`);
      if (current && name) calls.get(current)?.add(name);
    }
    for (const [key, child] of Object.entries(node)) if (key !== 'name' || node.type !== 'SimpleCommand') visit(child, current);
  };
  visit(tree);
  const reaches = (start: string, name: string, seen = new Set<string>()): boolean => {
    if (seen.has(name)) return false;
    seen.add(name);
    return [...calls.get(name) ?? []].some(next => next === start || reaches(start, next, seen));
  };
  for (const name of calls.keys()) if (reaches(name, name))
    throw new SyntaxError(`function ${name} calls itself; use a finite for loop`);
}

/** `changedPaths`: files the command created or rewrote; `removedPaths`: files it removed (a move's old path), when there are some. */
export type FolderBashResult = { exitCode: number; stdout: string; stderr: string; changedPaths: string[]; removedPaths?: string[] };
export type FolderBashOptions = { network?: boolean; python?: PythonHost; ask?: AskHost; call?: CallHost; read?: ReadHost;
  apply?: (name: string, path: string) => Promise<unknown>;
  /** Session-scoped Neuralese handle registry shared across bash, python, and repeated tool invocations. */
  neuraleseHandles?: NeuraleseHandleTable;
  /** The directory the command starts in: absolute under /workspace, or relative to it (default /workspace). */
  cwd?: string;
  /** Environment variables for this command, over the shell's own. */
  env?: Record<string, string>;
  /** Stops the command at its next statement boundary. */
  signal?: AbortSignal;
  /** Arguments appended to the first command as they are, without shell parsing (an argv run as `command`, `args`). */
  args?: string[] };
export async function runFolderBash(folder: Folder, command: string, options: FolderBashOptions = {}): Promise<FolderBashResult> {
  const before = folderContents(folder);
  const handles = options.neuraleseHandles ?? options.python?.neuraleseHandles ?? new NeuraleseHandleTable();
  const changes = defineCommand('changes', async () => ({ stdout: JSON.stringify(folder.diffSync().changes.map(change =>
    ({ path: change.path, kind: change.kind })), null, 2) + '\n', stderr: '', exitCode: 0 }));
  const pythonCommand = (name: string) => defineCommand(name, async (args, ctx) => {
    try {
      let source: string;
      let stdin = '';
      let argv: string[] = [name];
      if (args[0] === '-c') {
        source = args[1] ?? '';
        stdin = decodeStdin(ctx.stdin);
        argv = ['-c', ...args.slice(2)];
      } else if (args[0] === '-' || !args.length) {
        source = decodeStdin(ctx.stdin);
        argv = ['-', ...args.slice(1)];
      } else {
        const rawPath = args[0]!;
        const relPath = rawPath.startsWith(`${ROOT}/`) ? rawPath.slice(ROOT.length + 1) :
          ctx.cwd && ctx.cwd !== ROOT && ctx.cwd.startsWith(`${ROOT}/`) ? `${ctx.cwd.slice(ROOT.length + 1)}/${rawPath}` : rawPath;
        source = await folder.readText(relPath);
        stdin = decodeStdin(ctx.stdin);
        argv = args;
      }
      const pythonHost: PythonHost = {
        ...options.python,
        read: options.python?.read ?? options.read,
        neuraleseHandles: handles,
        stdin,
        argv,
      };
      const result = await runFolderPython(folder, source, pythonHost, undefined, ctx.cwd);
      return { stdout: result.stdout ? `${result.stdout}\n` : '', stderr: result.stderr, exitCode: 0 };
    } catch (error) { return { stdout: '', stderr: String(error), exitCode: 1 }; }
  });
  const sqlite = defineCommand('sqlite3', async (args, ctx) => {
    const flags: string[] = [], positional: string[] = [];
    let separator = '|';
    for (let index = 0; index < args.length; index++) {
      const arg = args[index]!;
      if (arg === '-separator') {
        if (args[index + 1] === undefined) return { stdout: '', stderr: '-separator needs a value', exitCode: 1 };
        separator = args[++index]!;
      } else if (arg.startsWith('-')) flags.push(arg);
      else positional.push(arg);
    }
    const database = positional[0], sql = positional.slice(1).join(' ') || decodeStdin(ctx.stdin);
    if (!database) return { stdout: '', stderr: 'sqlite3 needs a database path', exitCode: 1 };
    const script = `import sqlite3, csv, io, json\n` +
      `con = sqlite3.connect(${JSON.stringify(database)})\n` +
      `sql = ${JSON.stringify(sql)}\n` +
      `rows = []; columns = []\n` +
      `pending = ''\n` +
      `for char in sql:\n` +
      `    pending += char\n` +
      `    if char == ';' and sqlite3.complete_statement(pending):\n` +
      `        cur = con.execute(pending)\n` +
      `        if cur.description: columns = [item[0] for item in cur.description]; rows = cur.fetchall()\n` +
      `        pending = ''\n` +
      `if pending.strip():\n` +
      `    cur = con.execute(pending)\n` +
      `    if cur.description: columns = [item[0] for item in cur.description]; rows = cur.fetchall()\n` +
      `con.commit(); con.close()\n` +
      `buffer = io.StringIO()\n` +
      (flags.includes('-json') ? `print(json.dumps([dict(zip(columns, row)) for row in rows]))\n` :
        `writer = csv.writer(buffer, delimiter=${JSON.stringify(flags.includes('-csv') ? ',' : separator)}, lineterminator='\\n')\n` +
        `${flags.includes('-header') ? 'writer.writerow(columns)\n' : ''}writer.writerows(rows)\n` +
        `print(buffer.getvalue(), end='')\n`);
    try {
      const result = await runFolderPython(folder, script, options.python, undefined, ctx.cwd);
      return { stdout: result.stdout ? `${result.stdout}\n` : '', stderr: result.stderr, exitCode: 0 };
    } catch (error) { return { stdout: '', stderr: String(error), exitCode: 1 }; }
  });
  const natlang = defineCommand('natlang', async (args, ctx) => {
    try {
      if (args[0] === 'ask') {
        if (!options.ask) throw new Error('natlang calls are unavailable outside a natlang runtime');
        const parsed = parseAskArgs(args.slice(1));
        return { stdout: await executeNatlangAsk(folder, parsed.instruction, decodeStdin(ctx.stdin), parsed.options, options.ask, handles),
          stderr: '', exitCode: 0 };
      }
      if (args[0] === 'call') {
        if (!options.call) throw new Error('natlang calls are unavailable outside a natlang runtime');
        const words = args.slice(1).filter(arg => arg !== '--lines' && arg !== '--jsonl');
        if (words.length !== 1) throw new Error('usage: natlang call NAME|FILE.nl [--lines|--jsonl]');
        const lines = args.includes('--lines'), jsonl = args.includes('--jsonl');
        if (lines && jsonl) throw new Error('--lines and --jsonl are mutually exclusive');
        return { stdout: await executeNatlangCall(words[0]!, decodeStdin(ctx.stdin), lines ? 'line' : jsonl ? 'jsonl' : 'whole', options.call, { handles }),
          stderr: '', exitCode: 0 };
      }
      if (args[0] === 'read') {
        if (!options.read) throw new Error('natlang read is unavailable outside a natlang runtime');
        const parsed = parseReadArgs(args.slice(1));
        return { stdout: await executeNatlangRead(parsed.handle, decodeStdin(ctx.stdin), parsed.options, options.read, handles),
          stderr: '', exitCode: 0 };
      }
      if (args[0] === 'apply') {
        if (!options.apply) throw new Error('natlang reducers are unavailable outside a natlang runtime');
        if (args.length !== 3) throw new Error('usage: natlang apply REDUCER DIR');
        const value = dehydrateHandles(await options.apply(args[1]!, args[2]!), handles);
        return { stdout: `${value === null || typeof value === 'object' ? JSON.stringify(value) : String(value)}\n`,
          stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: 'usage: natlang ask|call|read|apply ...', exitCode: 2 };
    } catch (error) { return { stdout: '', stderr: String(error), exitCode: 1 }; }
  });
  // The folder is the home directory too: `~`, `cd` and $HOME stay inside it.
  const memory = bashMemory();
  const bash = new Bash({ fs: shellFs(folder, memory), cwd: ROOT, env: { HOME: ROOT }, python: false, javascript: false,
    ...(options.network === false ? {} : { network: { dangerouslyAllowFullInternetAccess: true } }),
    customCommands: [changes, pythonCommand('python'), pythonCommand('python3'), sqlite, natlang],
    executionLimits: { maxCommandCount: 1000, maxLoopIterations: 10000, ...memoryLimits(memory) } });
  checkBashAst(bash.transform(command).ast);
  const result = await bash.exec(command, { ...(options.cwd === undefined ? {} : { cwd: bash.fs.resolvePath(ROOT, options.cwd) }),
    ...(options.env ? { env: options.env } : {}), ...(options.signal ? { signal: options.signal } : {}),
    ...(options.args ? { args: options.args } : {}) });
  // just-bash names the byte limit it hit ("cat: aggregate input size limit exceeded (268435456 bytes)"); the
  // teaching sentence says what to do about it, once.
  const stderr = memory && /\b(size|byte|string|length|output) limit exceeded|\boutput size exceeded/.test(result.stderr) &&
    !result.stderr.includes(memory.message) ? `${result.stderr.replace(/\n?$/, '\n')}${memory.message}\n` : result.stderr;
  return { exitCode: result.exitCode, stdout: result.stdout, stderr, ...pathsChangedSince(folder, before) };
}
