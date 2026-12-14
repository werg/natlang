/** Stage the built runtime into an npm package directory under npm-packages/. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const kind = process.argv[2];
if (!['node', 'browser'].includes(kind)) throw new Error('usage: stage-npm-package.mjs node|browser');
const source = join(root, 'ts-host', 'dist');
const destination = join(root, 'npm-packages', kind, 'dist');
rmSync(destination, { recursive: true, force: true }); mkdirSync(destination, { recursive: true });

/** Copy a tree, keeping the files `keep` accepts and skipping the directories in `skip`. */
function copyTree(from, to, keep, skip = []) {
  for (const name of readdirSync(from)) {
    const path = join(from, name), target = join(to, name);
    if (skip.includes(path) || name === '.natlang') continue;
    if (statSync(path).isDirectory()) { mkdirSync(target, { recursive: true }); copyTree(path, target, keep, skip); }
    else if (keep(path)) cpSync(path, target);
  }
}

if (kind === 'node') {
  const { STOCK_MODELS } = await import(new URL('../ts-host/dist/llama/model-catalog.js', import.meta.url));
  if (STOCK_MODELS.some(model => new URL(model.downloadUrl).protocol !== 'https:'))
    throw new Error('every stock model needs an HTTPS downloadUrl before @natlang/node can be packed');
  const adaptationExamples = join(root, 'npm-packages', 'node', 'examples', 'adaptation');
  mkdirSync(adaptationExamples, { recursive: true });
  copyTree(join(root, 'examples', 'adaptation'), adaptationExamples, () => true);
  // The whole Node build, without the browser bundle and the repository's teacher tooling.
  copyTree(source, destination, () => true, [
    join(source, 'browser'),
    join(source, 'teacher'),
    join(source, 'improvement', 'teacher.js'),
    join(source, 'improvement', 'teacher.d.ts'),
  ]);
  // Program self-teaching loads these runtime definitions in installed packages
  // too; repository-only teacher tooling remains excluded.
  const guidanceAssets = join(root, 'npm-packages', 'node', 'applications', 'guidance-writer');
  rmSync(guidanceAssets, { recursive: true, force: true });
  mkdirSync(guidanceAssets, { recursive: true });
  copyTree(join(root, 'applications', 'guidance-writer'), guidanceAssets,
    path => /\.(?:nl|ts|json)$/.test(path), ['node_modules'].map(name => join(root, 'applications', 'guidance-writer', name)));
  const pythonAssets = join(root, 'npm-packages', 'node', 'vendor', 'pyodide');
  mkdirSync(pythonAssets, { recursive: true });
  for (const name of readdirSync(join(root, 'ts-host', 'vendor', 'pyodide')))
    cpSync(join(root, 'ts-host', 'vendor', 'pyodide', name), join(pythonAssets, name));
  cpSync(join(root, 'ts-host', 'prelude.js'), join(root, 'npm-packages', 'node', 'prelude.js'));
  const axVendorSource = join(root, 'vendor', 'ax-gepa');
  const axVendorTarget = join(root, 'npm-packages', 'node', 'vendor', 'ax-gepa');
  mkdirSync(axVendorTarget, { recursive: true });
  for (const name of ['LICENSE', 'CHANGES.md', 'UPSTREAM.json'])
    cpSync(join(axVendorSource, name), join(axVendorTarget, name));
  // The dashboard's static UI sits beside dist/ as in ts-host (src/dashboard/server.ts resolves ../../dashboard).
  const dashboardAssets = join(root, 'npm-packages', 'node', 'dashboard');
  rmSync(dashboardAssets, { recursive: true, force: true }); cpSync(join(root, 'ts-host', 'dashboard'), dashboardAssets, { recursive: true });
  // The coding-agent skills `natlang skills install` copies (src/cli/main.ts resolves ../../skills from dist/cli).
  const skills = join(root, 'npm-packages', 'node', 'skills');
  rmSync(skills, { recursive: true, force: true });
  for (const name of ['natlang-authoring', 'natlang-integration', 'natlang-adaptation']) cpSync(join(root, 'skills', name), join(skills, name), { recursive: true });
  const modelAssets = join(root, 'npm-packages', 'node', 'model-assets');
  rmSync(modelAssets, { recursive: true, force: true }); mkdirSync(modelAssets, { recursive: true });
  for (const template of new Set(STOCK_MODELS.map(model => model.template)))
    cpSync(join(root, 'models', 'templates', template), join(modelAssets, template));
  // Verify npm-packages/node/package.json exports (including ./register and ./plugins) point to staged files.
  const nodePackageDir = join(root, 'npm-packages', 'node');
  const nodePkg = JSON.parse(readFileSync(join(nodePackageDir, 'package.json'), 'utf8'));
  for (const required of ['./register', './plugins']) {
    if (!nodePkg.exports?.[required]) throw new Error(`npm-packages/node/package.json missing required export ${required}`);
  }
  for (const [subpath, target] of Object.entries(nodePkg.exports ?? {})) {
    const entries = typeof target === 'string' ? [target] : Object.values(target ?? {});
    for (const rel of entries) {
      if (typeof rel === 'string' && !existsSync(join(nodePackageDir, rel)))
        throw new Error(`npm-packages/node export ${subpath} points to missing staged file ${rel}`);
    }
  }
} else {
  // The single-file bundle and its WASM assets at the package root; declarations keep the build's layout.
  for (const name of readdirSync(join(source, 'browser')))
    if (['natlang.js', 'std.js', 'wllama-compat.js'].includes(name) || name.endsWith('.wasm')) cpSync(join(source, 'browser', name), join(destination, name));
  cpSync(join(source, 'browser', 'pyodide'), join(destination, 'pyodide'), { recursive: true });
  cpSync(join(source, 'browser', 'chunks'), join(destination, 'chunks'), { recursive: true });
  const types = join(destination, 'types'); mkdirSync(types, { recursive: true });
  copyTree(source, types, path => path.endsWith('.d.ts') &&
    !path.includes('/evaluation/') && !path.includes('/optimization/'), [join(source, 'teacher')]);
}
