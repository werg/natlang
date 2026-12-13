import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { untrusted, type TargetContext } from '@natlang/node';
import parseQuestion from './parseQuestion.nl';
import { classify } from './cache.js';
import { offlineQuery } from './offline.js';
import { parseContext } from './records.js';
import { indexUsers, pairs, validate } from './predicate.js';

export async function main(ctx: TargetContext): Promise<number> {
  const args = ctx.arguments as Record<string, string>;
  const rows = parseContext(readFileSync(args.context!, 'utf8'));
  const question = readFileSync(args.question!, 'utf8').trim();
  const mock = args['mock-labels'];
  const { query, labels, cache_hits, cache_misses } = await ctx.runtime.run(async () => {
    const query = validate(mock ? offlineQuery(question) : await parseQuestion(untrusted(question, 'query')));
    const result = await classify(ctx, rows.map(row => row.text), args.cache, mock);
    return { query, ...result };
  });

  const users = indexUsers(rows, labels);
  const file = openSync(args.output!, 'w');
  let pairs_count = 0;
  try {
    let buffer = '';
    for (const line of pairs(users, query)) {
      buffer += line;
      pairs_count++;
      if (buffer.length >= 65536) {
        writeFileSync(file, buffer);
        buffer = '';
      }
    }
    writeFileSync(file, buffer);
  } finally {
    closeSync(file);
  }
  const model_calls = mock ? 0 : 1 + cache_misses;
  ctx.io.output.write(JSON.stringify({ pairs_count, model_calls, cache_hits, cache_misses }) + '\n');
  return 0;
}
