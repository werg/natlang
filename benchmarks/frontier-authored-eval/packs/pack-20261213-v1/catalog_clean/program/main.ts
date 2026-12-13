import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { untrusted, type TargetContext } from '@natlang/node';
import extract from './extract.nl';
import category from './category.nl';
import { normalize } from './normalize.js';
import type { Department, Fields, VendorFeedItem } from './types.js';

type Reading = { fields: Fields; department: Department };

async function interpret(item: VendorFeedItem): Promise<Reading> {
  const payload = untrusted(JSON.stringify(item.raw_payload), 'vendor payload');
  const [fields, department] = await Promise.all([extract(payload), category(payload)]);
  return { fields, department };
}

// Only reuse semantic readings for identical vendor data. Always reapply the
// current allowlist, rates and invariants, even on a cache hit.
async function adapt(item: VendorFeedItem, directory: string): Promise<Reading> {
  const key = createHash('sha256').update(JSON.stringify([item.vendor_id, item.raw_payload])).digest('hex');
  const file = join(directory, 'catalog-v1-' + key + '.json');
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const reading = await interpret(item);
  await mkdir(directory, { recursive: true });
  const temp = file + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(reading), { mode: 0o600 });
  await rename(temp, file);
  return reading;
}

export async function main(context: TargetContext): Promise<number> {
  const args = context.arguments;
  if (args.mode !== 'cold' && args.mode !== 'adapting') throw new Error('Expected --mode cold or adapting');
  const item: VendorFeedItem = JSON.parse(await readFile(String(args.input), 'utf8'));
  const directory = String(args['state-dir'] ?? context.stateDirectory);
  const { fields, department } = await context.runtime.run(() =>
    args.mode === 'adapting' ? adapt(item, directory) : interpret(item));
  const result = JSON.stringify(normalize(item, fields, department)) + '\n';
  if (args.output) await writeFile(String(args.output), result);
  else context.io.output.write(result);
  return 0;
}
