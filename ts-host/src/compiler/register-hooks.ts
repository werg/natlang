/**
 * Async `node:module` loader hooks fallback for Node 22 versions before synchronous `registerHooks`.
 * Invoked only when `module.registerHooks` is unavailable.
 */
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NEUTRAL_RUNTIME_SPECIFIER } from './runtime-specifier.js';
import { compileNlModuleSource, RUNTIME_ENTRY_URL, transformNatlangFile } from './transform-file.js';

const TS_EXT = /\.(?:ts|tsx|mts)$/;
const NL_EXT = /\.nl(?:\?.*)?$/;

type ResolveContext = { parentURL?: string; conditions?: string[]; importAttributes?: Record<string, string> };
type ResolveResult = { url: string; format?: string | null; shortCircuit?: boolean };
type LoadContext = { format?: string | null; conditions?: string[]; importAttributes?: Record<string, string> };
type LoadResult = { format: string; source?: string | ArrayBuffer | ArrayBufferView; shortCircuit?: boolean };

const nlCache = new Map<string, { mtimeMs: number; size: number; source: string }>();

function loadCachedNl(filePath: string): string {
  const stat = statSync(filePath);
  const cached = nlCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.source;
  const source = compileNlModuleSource(filePath, { runtimeSpecifier: RUNTIME_ENTRY_URL, live: false });
  nlCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, source });
  return source;
}

export async function resolve(
  specifier: string,
  context: ResolveContext,
  nextResolve: (specifier: string, context?: ResolveContext) => Promise<ResolveResult>,
): Promise<ResolveResult> {
  if (specifier === NEUTRAL_RUNTIME_SPECIFIER) {
    return { url: RUNTIME_ENTRY_URL, format: 'module', shortCircuit: true };
  }
  if (NL_EXT.test(specifier) && context.parentURL) {
    const url = new URL(specifier, context.parentURL).href;
    return { url, format: 'module', shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(
  url: string,
  context: LoadContext,
  nextLoad: (url: string, context?: LoadContext) => Promise<LoadResult>,
): Promise<LoadResult> {
  if (!url.startsWith('file:')) return nextLoad(url, context);
  const filePath = fileURLToPath(url.split('?')[0]!);
  if (filePath.endsWith('.nl')) {
    return { format: 'module', source: loadCachedNl(filePath), shortCircuit: true };
  }
  if (TS_EXT.test(filePath) && !filePath.endsWith('.d.ts') && !filePath.includes('/node_modules/') && !filePath.includes('\\node_modules\\')) {
    const transformed = transformNatlangFile(filePath, { runtimeSpecifier: RUNTIME_ENTRY_URL });
    if (transformed) {
      return { format: 'module', source: transformed.code, shortCircuit: true };
    }
  }
  return nextLoad(url, context);
}
