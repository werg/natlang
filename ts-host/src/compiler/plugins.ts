/**
 * Drop-in bundler plugins for zero-build NatLang development:
 * - `natlangEsbuildPlugin()` for esbuild / tsup / TSX build pipelines
 * - `natlangVitePlugin()` for Vite / Vitest / Rollup
 *
 * Both transform `.ts`/`.tsx` files containing inline `nl` expressions and load `.nl` modules cleanly,
 * passing non-NatLang files through untouched at zero cost.
 */
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { NEUTRAL_RUNTIME_SPECIFIER } from './runtime-specifier.js';
import {
  compileNlModuleSource,
  defaultRuntimeSpecifierFor,
  mayUseNatlangInline,
  RUNTIME_ENTRY_PATH,
  transformNatlangSource,
} from './transform-file.js';

export type NatlangEsbuildPluginOptions = {
  /** Package root for `.nl` resolution (default: nearest package.json / natlang.json). */
  root?: string;
  /** Load `.nl` files from disk at runtime via `loadNatlang(..., { live: true })` instead of embedding parsed records (default: false). */
  live?: boolean;
  /** Runtime module specifier for emitted imports (default: `@natlang/node` when resolvable/external, else local runtime entry). */
  runtimeSpecifier?: string;
};

/** Structural esbuild plugin types so callers do not need `@types/esbuild` or `esbuild` installed to typecheck. */
export type EsbuildPluginBuildLike = {
  initialOptions?: { external?: string[] };
  onResolve(
    options: { filter: RegExp; namespace?: string },
    callback: (args: { path: string; importer: string; resolveDir: string }) => { path: string; namespace?: string } | null | undefined | Promise<{ path: string; namespace?: string } | null | undefined>,
  ): void;
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: { path: string; namespace: string }) => { contents: string; loader?: 'js' | 'jsx' | 'ts' | 'tsx'; resolveDir?: string } | null | undefined | Promise<{ contents: string; loader?: 'js' | 'jsx' | 'ts' | 'tsx'; resolveDir?: string } | null | undefined>,
  ): void;
};

export type NatlangEsbuildPlugin = {
  name: 'natlang';
  setup(build: EsbuildPluginBuildLike): void;
};

/**
 * Standard esbuild plugin (`name: 'natlang'`) that transforms `.ts`/`.tsx` files using NatLang
 * (`nl` expressions / `natlang:runtime`) and bundles `.nl` imports cleanly.
 */
export function natlangEsbuildPlugin(options: NatlangEsbuildPluginOptions = {}): NatlangEsbuildPlugin {
  return {
    name: 'natlang',
    setup(build) {
      const external = build.initialOptions?.external;
      build.onResolve({ filter: /^natlang:runtime$/ }, () => ({
        path: options.runtimeSpecifier ?? RUNTIME_ENTRY_PATH,
      }));

      build.onLoad({ filter: /\.nl$/ }, args => {
        const specifier = options.runtimeSpecifier ?? defaultRuntimeSpecifierFor(args.path, external);
        const contents = compileNlModuleSource(args.path, {
          root: options.root,
          runtimeSpecifier: specifier,
          live: options.live ?? false,
          embed: !options.live,
        });
        return { contents, loader: 'js', resolveDir: dirname(args.path) };
      });

      build.onLoad({ filter: /\.(?:ts|tsx|mts)$/ }, args => {
        if (args.path.endsWith('.d.ts') || args.path.includes('/node_modules/') || args.path.includes('\\node_modules\\')) {
          return null;
        }
        const source = readFileSync(args.path, 'utf8');
        if (!mayUseNatlangInline(source)) return null;
        const specifier = options.runtimeSpecifier ?? defaultRuntimeSpecifierFor(args.path, external);
        const transformed = transformNatlangSource(args.path, source, {
          root: options.root,
          runtimeSpecifier: specifier,
          jsx: args.path.endsWith('.tsx') ? 'preserve' : undefined,
        });
        if (!transformed) return null;
        return {
          contents: transformed.code,
          loader: args.path.endsWith('.tsx') ? 'jsx' : 'js',
          resolveDir: dirname(args.path),
        };
      });
    },
  };
}

export type NatlangVitePluginOptions = {
  /** Package root for every `.nl` file (default: nearest package.json / natlang.json above each file). */
  root?: string;
  /** Follow edited `.nl` sources while the dev/test process runs (default: true). */
  live?: boolean;
  /** Runtime module specifier for emitted imports (default: resolved `@natlang/node` entry). */
  runtimeSpecifier?: string;
};

/**
 * Standard Vite / Vitest / Rollup plugin (`name: 'natlang'`, `enforce: 'pre'`) that transforms
 * `.ts`/`.tsx` files using NatLang (`nl` expressions) and loads `.nl` modules.
 */
export function natlangVitePlugin(options: NatlangVitePluginOptions = {}) {
  const defaultSpecifier = options.runtimeSpecifier ?? RUNTIME_ENTRY_PATH;
  return {
    name: 'natlang' as const,
    enforce: 'pre' as const,
    resolveId(id: string): string | null {
      return id === NEUTRAL_RUNTIME_SPECIFIER ? defaultSpecifier : null;
    },
    load(id: string): string | null {
      const file = id.split('?')[0]!;
      if (!file.endsWith('.nl')) return null;
      return compileNlModuleSource(file, {
        root: options.root,
        runtimeSpecifier: defaultSpecifier,
        live: options.live ?? true,
      });
    },
    transform(code: string, id: string): { code: string; map: null } | null {
      const file = id.split('?')[0]!;
      if (!/\.(?:ts|tsx|mts)$/.test(file) || file.endsWith('.d.ts') || file.includes('/node_modules/') || file.includes('\\node_modules\\')) {
        return null;
      }
      if (!mayUseNatlangInline(code)) return null;
      const transformed = transformNatlangSource(file, code, {
        root: options.root,
        runtimeSpecifier: defaultSpecifier,
        jsx: file.endsWith('.tsx') ? 'preserve' : undefined,
      });
      if (!transformed) return null;
      return { code: transformed.code, map: null };
    },
  };
}
