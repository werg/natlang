/** Node adapter for the project compiler: real files, `ts.sys` for libraries and dependencies. */
import ts from 'typescript';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileProject, type BuildOptions, type BuildResult, type ProjectFiles } from './project.js';

export const nodeProjectFiles: ProjectFiles = {
  isFile: path => existsSync(path) && statSync(path).isFile(),
  isDirectory: path => existsSync(path) && statSync(path).isDirectory(),
  list: dir => readdirSync(dir),
  read: path => readFileSync(path, 'utf8'),
  readBytes: path => new Uint8Array(readFileSync(path)),
  write: (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); },
  compiler: ts.sys,
};

/** Node's type declarations, shipped with the runtime for projects that do not install them. */
const NODE_TYPE_ROOTS = [dirname(dirname(createRequire(import.meta.url).resolve('@types/node/package.json')))];

/** NatLang runtime declarations shipped alongside this host build, for projects outside a checkout/node_modules tree. */
const DEFAULT_RUNTIME_TYPES = (() => {
  const candidates = [
    fileURLToPath(new URL('../index.d.ts', import.meta.url)),
    fileURLToPath(new URL('../../dist/index.d.ts', import.meta.url)),
  ];
  const types = candidates.find(path => existsSync(path));
  return types ? { specifiers: ['@natlang/node'], types } : undefined;
})();

export function buildProject(options: Omit<BuildOptions, 'files'> & { files?: ProjectFiles }): BuildResult {
  return compileProject({ runtimeTypeRoots: NODE_TYPE_ROOTS,
    ...(DEFAULT_RUNTIME_TYPES ? { runtimeTypes: DEFAULT_RUNTIME_TYPES } : {}),
    ...options, project: resolve(options.project), files: options.files ?? nodeProjectFiles,
    ...(options.outDir ? { outDir: resolve(options.outDir) } : {}) });
}

export function checkProject(project: string, options: Omit<BuildOptions, 'project' | 'emit' | 'files'> = {}): BuildResult {
  return buildProject({ ...options, project, emit: false });
}
