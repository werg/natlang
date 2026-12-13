/** CLI target entry for SemBench Movies NatLang adapter: `natlang run benchmarks/sembench-movies/program -- input.json`. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TargetContext } from '@natlang/node';
import { runMovieQuery, type AdapterOptions, type RawReviewInput } from './adapter.js';
import type { MovieRecord } from './types.js';

type RunnerPayload = {
  queryId: number;
  movies: MovieRecord[];
  reviews: RawReviewInput[];
  options?: AdapterOptions;
};

export async function main(context: TargetContext): Promise<number> {
  const args = (context.arguments ?? {}) as { input?: string };
  const inputPath = args.input ?? context.args[0];
  const raw = inputPath
    ? readFileSync(resolve(context.workspace, inputPath), 'utf8')
    : readFileSync(0, 'utf8');
  const payload = JSON.parse(raw) as RunnerPayload;
  const result = await context.runtime.run(() =>
    runMovieQuery(payload.queryId, payload.movies ?? [], payload.reviews ?? [], payload.options ?? {}),
  );
  context.io.output.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}
