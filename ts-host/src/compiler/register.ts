/**
 * Drop-in Node 22+ module hook for zero-build NatLang execution:
 *
 *   node --import @natlang/node/register my-app.ts
 *
 * Compiles `.ts`/`.tsx`/`.mts` files containing inline `nl` expressions on the fly (cached in memory
 * by file path + mtime/size + content hash), handles direct `.nl` module imports,
 * resolves `natlang:runtime`, and passes all non-NatLang files through untouched at zero cost.
 */
import { statSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { fileURLToPath } from 'node:url';
import { NEUTRAL_RUNTIME_SPECIFIER } from './runtime-specifier.js';
import { clearTransformCache, compileNlModuleSource, RUNTIME_ENTRY_URL, transformNatlangFile } from './transform-file.js';

export type RegisterNatlangOptions = {
  /** Package root for `.nl` resolution (default: nearest package.json / natlang.json). */
  root?: string;
  /** Follow edited `.nl` files while the process runs (default: false). */
  live?: boolean;
};

const TS_EXT = /\.(?:ts|tsx|mts)$/;
const NL_EXT = /\.nl(?:\?.*)?$/;

const nlCache = new Map<string, { mtimeMs: number; size: number; source: string }>();
let registered = false;

function loadCachedNl(filePath: string, options: RegisterNatlangOptions): string {
  const stat = statSync(filePath);
  const key = `${filePath}\0${options.root ?? ''}\0${options.live ?? false}`;
  const cached = nlCache.get(key);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.source;
  const source = compileNlModuleSource(filePath, {
    root: options.root,
    runtimeSpecifier: RUNTIME_ENTRY_URL,
    live: options.live ?? false,
  });
  nlCache.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, source });
  return source;
}

/** Clear in-memory compiled `.ts` and `.nl` loader caches. */
export function clearNatlangLoaderCache(): void {
  nlCache.clear();
  clearTransformCache();
}

/** Register Node's NatLang module hooks (idempotent). Called automatically when loaded via `node --import @natlang/node/register`. */
export function registerNatlangHooks(options: RegisterNatlangOptions = {}): boolean {
  if (registered) return false;
  registered = true;

  type SyncHooksApi = {
    registerHooks?: (hooks: {
      resolve?: (
        specifier: string,
        context: { parentURL?: string },
        nextResolve: (specifier: string, context?: { parentURL?: string }) => { url: string; format?: string | null; shortCircuit?: boolean },
      ) => { url: string; format?: string | null; shortCircuit?: boolean };
      load?: (
        url: string,
        context: { format?: string | null },
        nextLoad: (url: string, context?: { format?: string | null }) => { format: string; source?: string | ArrayBuffer | ArrayBufferView; shortCircuit?: boolean },
      ) => { format: string; source?: string | ArrayBuffer | ArrayBufferView; shortCircuit?: boolean };
    }) => unknown;
    register?: (specifier: string | URL) => void;
  };

  const mod = nodeModule as unknown as SyncHooksApi;
  if (typeof mod.registerHooks === 'function') {
    mod.registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === NEUTRAL_RUNTIME_SPECIFIER) {
          return { url: RUNTIME_ENTRY_URL, format: 'module', shortCircuit: true };
        }
        if (NL_EXT.test(specifier) && context.parentURL) {
          return { url: new URL(specifier, context.parentURL).href, format: 'module', shortCircuit: true };
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (!url.startsWith('file:')) return nextLoad(url, context);
        const filePath = fileURLToPath(url.split('?')[0]!);
        if (filePath.endsWith('.nl')) {
          return { format: 'module', source: loadCachedNl(filePath, options), shortCircuit: true };
        }
        if (TS_EXT.test(filePath) && !filePath.endsWith('.d.ts') && !filePath.includes('/node_modules/') && !filePath.includes('\\node_modules\\')) {
          const transformed = transformNatlangFile(filePath, {
            root: options.root,
            runtimeSpecifier: RUNTIME_ENTRY_URL,
          });
          if (transformed) {
            return { format: 'module', source: transformed.code, shortCircuit: true };
          }
        }
        return nextLoad(url, context);
      },
    });
    return true;
  }

  if (typeof mod.register === 'function') {
    mod.register(new URL('./register-hooks.js', import.meta.url));
    return true;
  }

  throw new Error('NatLang register requires Node 22+ with node:module registerHooks or register support.');
}

// Auto-register when loaded via `node --import @natlang/node/register`.
registerNatlangHooks();
