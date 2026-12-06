/**
 * On-the-fly single-file NatLang TypeScript transform and `.nl` module generator.
 * Shared by the Node `--import @natlang/node/register` hook and bundler plugins (`esbuild`, `Vite`).
 * Files that do not mention `nl` or `natlang:runtime` bypass TypeScript completely at zero cost.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { findApplicationContext, loadCallableFolder, loadNamedFunction, type SourceFiles } from '../runtime/loader.js';
import { joinSourcePath, normalizeSourcePath } from '../runtime/source-path.js';
import { createNatlangCompilerHost } from './host.js';
import { analyzeInlineLambdas } from './inline.js';
import { INTRINSICS_FILE, SURFACE_MODULE_FILE } from './intrinsics.js';
import { analysisLowering, natlangTransformer } from './lower.js';
import { formatDiagnostics, natlangDeclaration } from './project.js';
import { NEUTRAL_RUNTIME_SPECIFIER } from './runtime-specifier.js';

export const RUNTIME_ENTRY_PATH = fileURLToPath(new URL('../index.js', import.meta.url));
export const RUNTIME_ENTRY_URL = pathToFileURL(RUNTIME_ENTRY_PATH).href;
const RUNTIME_TYPES_PATH = fileURLToPath(new URL('../index.d.ts', import.meta.url));
const NODE_TYPE_ROOTS: string[] = (() => {
  try { return [dirname(dirname(createRequire(import.meta.url).resolve('@types/node/package.json')))]; }
  catch { return []; }
})();

/** Fast zero-allocation prefilter: plain TS/JS files without `nl` or `natlang:runtime` skip compilation. */
export function mayUseNatlangInline(source: string): boolean {
  return /\bnl\b|['"]natlang:runtime['"]/.test(source);
}

/** Nearest directory above `filePath` containing `natlang.json` or `package.json` (else `dirname(filePath)`). */
export function findPackageRoot(filePath: string): string {
  const start = dirname(resolve(filePath));
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'natlang.json')) || existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return start;
  }
}

/** Resolve `@natlang/node` if available from `filePath` (or marked external), else fall back to this runtime entry. */
export function defaultRuntimeSpecifierFor(filePath: string, external?: readonly string[]): string {
  if (external?.includes('@natlang/node')) return '@natlang/node';
  try {
    createRequire(resolve(filePath)).resolve('@natlang/node');
    return '@natlang/node';
  } catch {
    return RUNTIME_ENTRY_PATH;
  }
}

function fsSourceFiles(root: string): SourceFiles {
  const normRoot = normalizeSourcePath(resolve(root));
  return {
    root: normRoot,
    join: joinSourcePath,
    dirname: path => { const at = path.lastIndexOf('/'); return at <= 0 ? '/' : path.slice(0, at); },
    basename: (path, ext) => basename(path, ext),
    extname: path => extname(path),
    isFile: path => existsSync(path) && statSync(path).isFile(),
    isDirectory: path => existsSync(path) && statSync(path).isDirectory(),
    read: path => readFileSync(path, 'utf8'),
    list: dir => readdirSync(dir),
    relative: path => normalizeSourcePath(relative(normRoot, path)),
  };
}

export type CompileNlOptions = {
  /** Package root for `.nl` resolution (default: nearest package.json / natlang.json). */
  root?: string;
  /** Runtime module specifier to import `loadNatlang` or `__natlang` from. */
  runtimeSpecifier?: string;
  /** Follow edited `.nl` sources at runtime via `loadNatlang(..., { live })` (default: false). */
  live?: boolean;
  /** Embed the parsed `.nl` record directly via `__natlang.named(...)` for standalone bundles (default: false). */
  embed?: boolean;
};

/** Compile a `.nl` file into ESM JavaScript exporting its default `NatlangCallable`. */
export function compileNlModuleSource(filePath: string, options: CompileNlOptions = {}): string {
  const absPath = resolve(filePath);
  const root = resolve(options.root ?? findPackageRoot(absPath));
  const specifier = options.runtimeSpecifier ?? RUNTIME_ENTRY_URL;
  if (options.embed && !options.live) {
    const record = loadNamedFunction(absPath, fsSourceFiles(root));
    return `import { __natlang } from ${JSON.stringify(specifier)};\n` +
      `export default __natlang.named(${JSON.stringify(record.name)}, ${JSON.stringify(record)});\n`;
  }
  const rootSlash = root.endsWith('/') ? root : `${root}/`;
  return `import { loadNatlang } from ${JSON.stringify(specifier)};\n` +
    `export default loadNatlang(${JSON.stringify(absPath)}, ${JSON.stringify(rootSlash)}, { live: ${options.live ?? false} });\n`;
}

export type TransformNatlangOptions = {
  /** Package root (default: nearest package.json / natlang.json). */
  root?: string;
  /** Runtime module specifier for injected `__natlang` and rewritten `natlang:runtime` imports. */
  runtimeSpecifier?: string;
  /** Preserve JSX syntax for `.tsx` files (Vite / esbuild); default emits React JSX. */
  jsx?: 'preserve' | 'react-jsx';
};

export type TransformNatlangResult = {
  code: string;
  plans: number;
};

type CacheEntry = {
  hash: string;
  mtimeMs?: number;
  size?: number;
  nlMtimes: [string, number][];
  result: TransformNatlangResult | null;
};

const MAX_CACHE_ENTRIES = 512;
const transformCache = new Map<string, CacheEntry>();

export function clearTransformCache(): void {
  transformCache.clear();
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function detectFileRuntimeSpecifier(source: string): string | undefined {
  const match = /import\s*\{[^}]*\b(?:nl|iterateOn|createNatlangRuntime|defineNatlang)\b[^}]*\}\s*from\s*['"]([^'"]+)['"]/.exec(source);
  return match && match[1] !== NEUTRAL_RUNTIME_SPECIFIER ? match[1] : undefined;
}

function nlDepsValid(deps: readonly [string, number][]): boolean {
  for (const [path, mtimeMs] of deps) {
    try {
      if (statSync(path).mtimeMs !== mtimeMs) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function putCache(key: string, entry: CacheEntry): void {
  transformCache.delete(key);
  transformCache.set(key, entry);
  if (transformCache.size > MAX_CACHE_ENTRIES) {
    transformCache.delete(transformCache.keys().next().value!);
  }
}

/**
 * Transform a `.ts` / `.tsx` / `.mts` file containing NatLang `nl` expressions into runnable ESM JavaScript.
 * Returns `null` when the file needs no NatLang lowering (allowing callers to pass it through untouched).
 */
export function transformNatlangSource(
  filePath: string,
  code: string,
  options: TransformNatlangOptions = {},
  fileStat?: { mtimeMs: number; size: number },
): TransformNatlangResult | null {
  if (!mayUseNatlangInline(code)) return null;

  const absPath = normalizeSourcePath(resolve(filePath));
  const root = normalizeSourcePath(resolve(options.root ?? findPackageRoot(absPath)));
  const runtimeSpecifier = detectFileRuntimeSpecifier(code) ?? options.runtimeSpecifier ?? RUNTIME_ENTRY_URL;
  const cacheKey = `${absPath}\0${options.jsx ?? ''}\0${runtimeSpecifier}\0${root}`;
  const hash = sha256(code);

  const cached = transformCache.get(cacheKey);
  if (cached && cached.hash === hash && nlDepsValid(cached.nlMtimes)) {
    return cached.result;
  }

  const files = fsSourceFiles(root);
  const virtual = new Map<string, string>([[absPath, code]]);
  const nlMtimes: [string, number][] = [];
  const runtimeTypes = existsSync(RUNTIME_TYPES_PATH) ? RUNTIME_TYPES_PATH : SURFACE_MODULE_FILE;
  const paths: Record<string, string[]> = {
    [NEUTRAL_RUNTIME_SPECIFIER]: [runtimeTypes],
    '@natlang/node': [runtimeTypes],
    '@natlang/browser': [runtimeTypes],
    [RUNTIME_ENTRY_URL]: [runtimeTypes],
  };

  // Scan imports to synthesize virtual `.d.nl.ts` declarations for `.nl` imports and type `file://` runtime imports.
  const preProcessed = ts.preProcessFile(code, true, true);
  for (const imported of preProcessed.importedFiles) {
    const raw = imported.fileName;
    const clean = raw.split('?')[0]!;
    if (clean.endsWith('.nl') && (clean.startsWith('.') || clean.startsWith('/'))) {
      const target = normalizeSourcePath(resolve(dirname(absPath), clean));
      if (existsSync(target) && statSync(target).isFile()) {
        nlMtimes.push([target, statSync(target).mtimeMs]);
        const record = loadNamedFunction(target, files);
        virtual.set(target.replace(/\.nl$/, '.d.nl.ts'), natlangDeclaration(record, '@natlang/node'));
      }
    } else if (raw.startsWith('file://')) {
      try {
        const local = fileURLToPath(raw);
        const dts = local.replace(/\.[cm]?js$/, '.d.ts');
        if (existsSync(dts)) paths[raw] = [dts];
        else if (local === RUNTIME_ENTRY_PATH) paths[raw] = [runtimeTypes];
      } catch { /* ignore malformed URLs */ }
    }
  }

  const isTsx = absPath.endsWith('.tsx');
  const compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    esModuleInterop: true,
    allowArbitraryExtensions: true,
    noEmit: false,
    declaration: false,
    ...(isTsx ? { jsx: options.jsx === 'preserve' ? ts.JsxEmit.Preserve : ts.JsxEmit.ReactJSX } : {}),
    baseUrl: '/',
    paths,
    typeRoots: NODE_TYPE_ROOTS,
  };

  const host = createNatlangCompilerHost({
    options: compilerOptions,
    virtual,
    currentDirectory: root,
    files: ts.sys,
  });
  const program = ts.createProgram({
    rootNames: [INTRINSICS_FILE, absPath],
    options: compilerOptions,
    host,
  });
  const sourceFile = program.getSourceFile(absPath);
  if (!sourceFile) {
    putCache(cacheKey, { hash, mtimeMs: fileStat?.mtimeMs, size: fileStat?.size, nlMtimes, result: null });
    return null;
  }

  const relPath = normalizeSourcePath(relative(root, absPath)) || basename(absPath);
  const analysis = analyzeInlineLambdas(program, [sourceFile], {
    displayPath: file => normalizeSourcePath(relative(root, file.fileName)) || basename(file.fileName),
    sourceRevision: `${relPath}@${hash.slice(0, 12)}`,
    authored: true,
    topLevelAwait: true,
  });
  const errors = analysis.diagnostics.filter(d => d.severity === 'error');
  if (errors.length > 0) {
    throw new Error(`NatLang compile error in ${relPath}:\n${formatDiagnostics(errors)}`);
  }

  const hasNeutralRuntime = /['"]natlang:runtime['"]/.test(code);
  const hasLoweringWork =
    analysis.plans.length > 0 ||
    analysis.readouts.length > 0 ||
    analysis.instantiations.length > 0 ||
    hasNeutralRuntime;

  if (!hasLoweringWork) {
    putCache(cacheKey, { hash, mtimeMs: fileStat?.mtimeMs, size: fileStat?.size, nlMtimes, result: null });
    return null;
  }

  const contextDir = findApplicationContext(dirname(absPath), files);
  const contextJson = contextDir ? JSON.stringify(loadCallableFolder(contextDir, files)) : undefined;
  const rewrite = hasNeutralRuntime ? new Map([[NEUTRAL_RUNTIME_SPECIFIER, runtimeSpecifier]]) : undefined;

  const transformer = natlangTransformer({
    ...analysisLowering(analysis, item => `${relPath}:${item.line}`),
    checker: program.getTypeChecker(),
    runtime: '__natlang',
    context: contextJson,
    constrained: false,
    guardPrefix: JSON.stringify([basename(root), relPath]),
    modulePath: relPath,
    module: { natlangImports: new Set(), ...(rewrite ? { rewrite } : {}) },
  });

  let emitted: string | undefined;
  program.emit(
    sourceFile,
    (_fileName, text) => { emitted = text; },
    undefined,
    false,
    { before: [transformer] },
  );

  if (emitted === undefined) {
    putCache(cacheKey, { hash, mtimeMs: fileStat?.mtimeMs, size: fileStat?.size, nlMtimes, result: null });
    return null;
  }

  if (/\b__natlang\b/.test(emitted) && !/(?:\b(?:const|let|var)\s+__natlang\b|\bimport\s*\{[^}]*\b__natlang\b)/.test(emitted)) {
    emitted = `import { __natlang } from ${JSON.stringify(runtimeSpecifier)};\n` + emitted;
  }

  const result: TransformNatlangResult = { code: emitted, plans: analysis.plans.length };
  putCache(cacheKey, { hash, mtimeMs: fileStat?.mtimeMs, size: fileStat?.size, nlMtimes, result });
  return result;
}

/** Fast file-based entry point for Node loader hooks: skips disk reads on exact mtime+size cache hits. */
export function transformNatlangFile(filePath: string, options: TransformNatlangOptions = {}): TransformNatlangResult | null {
  const absPath = normalizeSourcePath(resolve(filePath));
  const stat = statSync(absPath);
  const root = normalizeSourcePath(resolve(options.root ?? findPackageRoot(absPath)));
  // Check fast stat-based cache hit before reading the file.
  for (const [key, entry] of transformCache) {
    if (key.startsWith(`${absPath}\0${options.jsx ?? ''}\0`) && key.endsWith(`\0${root}`) &&
        entry.mtimeMs === stat.mtimeMs && entry.size === stat.size && nlDepsValid(entry.nlMtimes)) {
      return entry.result;
    }
  }
  const code = readFileSync(absPath, 'utf8');
  return transformNatlangSource(absPath, code, options, { mtimeMs: stat.mtimeMs, size: stat.size });
}
