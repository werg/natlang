import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { untrusted, type TargetContext } from '@natlang/node';
import { semanticMap } from '@natlang/node/std';
import classifyInstance from './classifyInstance.nl';
import { category } from './predicate.js';
import type { Category } from './types.js';

function hash(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function dictionary(raw: string): Record<string, unknown> {
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected JSON object');
  return data;
}

export async function classify(ctx: TargetContext, texts: string[], path?: string, mockPath?: string) {
  const raw = mockPath ? readFileSync(mockPath, 'utf8') : undefined;
  const mock = raw === undefined ? undefined : dictionary(raw);
  const root = ctx.package?.root ?? ctx.workspace;
  const identity = mock ? hash('mock', raw) : hash('natlang', ctx.executorIdentity, ctx.modelEndpoint,
    process.env.NATLANG_PROFILE, process.env.NATLANG_MODEL, process.env.NATLANG_PROVIDER,
    readFileSync(join(root, 'classifyInstance.nl'), 'utf8'), readFileSync(join(root, 'types.ts'), 'utf8'));
  const cache = path && existsSync(path) ? dictionary(readFileSync(path, 'utf8')) : {};
  const labels = new Map<string, Category>();
  const missing: string[] = [];
  for (const text of new Set(texts)) {
    const key = hash(identity, text);
    if (Object.hasOwn(cache, key)) labels.set(text, category(cache[key]));
    else missing.push(text);
  }
  const cache_hits = labels.size;
  const results = mock
    ? missing.map(text => category(mock[text]))
    : await semanticMap(missing, text => classifyInstance(untrusted(text, 'instance')), { concurrency: 8 });
  missing.forEach((text, i) => {
    const label = category(results[i]);
    labels.set(text, label);
    if (path) cache[hash(identity, text)] = label;
  });
  if (path && (missing.length || !existsSync(path))) {
    const temp = path + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(cache));
    renameSync(temp, path);
  }
  return { labels, cache_hits, cache_misses: missing.length };
}
