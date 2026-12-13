#!/usr/bin/env node
/**
 * Standalone CLI runner for the Entity Matching benchmark.
 *
 * Compiles `benchmarks/entity-matching/` via NatLang's official `buildProject` into a temporary
 * cache directory (never polluting git) and executes `engine.js` with full `.nl` decision support.
 *
 * Examples:
 *   node benchmarks/entity-matching/run_benchmark.mjs --dataset abt-buy --arm frozen --scripted-model lexical --max-pairs 40
 *   node benchmarks/entity-matching/run_benchmark.mjs --dataset abt-buy --arm adapting --corrections 0,20,50,100,200 \
 *     --endpoint http://127.0.0.1:8000/v1 --model qwen3-8b --out /tmp/abt-buy.json
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildProject, formatDiagnostics } from '@natlang/node';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

function computeSourceHash() {
  const files = ['natlang.json', 'same_entity.nl', 'types.ts', 'blocking.ts', 'adaptation.ts', 'scorer.ts', 'datasets.ts', 'engine.ts', 'main.ts'];
  const hash = createHash('sha256');
  for (const name of files) {
    const p = join(here, name);
    if (existsSync(p)) {
      hash.update(name);
      hash.update('\0');
      hash.update(readFileSync(p));
      hash.update('\0');
    }
  }
  return hash.digest('hex').slice(0, 16);
}

const buildHash = computeSourceHash();
const outDir = join(tmpdir(), `natlang-entity-matching-${buildHash}`);
const entryJs = join(outDir, 'engine.js');

if (!existsSync(entryJs)) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'package.json'), JSON.stringify({ type: 'module' }) + '\n', 'utf8');
  const nmTarget = join(repoRoot, 'node_modules');
  const nmLink = join(outDir, 'node_modules');
  if (existsSync(nmTarget) && !existsSync(nmLink)) {
    try {
      symlinkSync(nmTarget, nmLink, 'dir');
    } catch {
      // Concurrent invocation may already have created the symlink.
    }
  }
  const built = buildProject({ project: here, outDir, emit: true });
  if (!built.ok) {
    process.stderr.write(`natlang build failed:\n${formatDiagnostics(built.diagnostics)}\n`);
    process.exit(1);
  }
}

const mod = await import(pathToFileURL(entryJs).href);
const code = await mod.runBenchmarkCli(process.argv.slice(2));
process.exit(code);
