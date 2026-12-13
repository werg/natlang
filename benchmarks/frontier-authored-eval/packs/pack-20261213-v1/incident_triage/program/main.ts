import type { TargetContext } from '@natlang/node';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import causeOf from './cause.nl';
import extract from './evidence.nl';
import resolveOwner from './owner.nl';
import { candidates, directOwner, policy } from './policy.js';
import type { Cause, CiIncident, IncidentTriage } from './types.js';

// In adapting mode reuse only the semantic decision for identical evidence.
// Never cache raw logs, ownership, retry outcomes or actions.
async function diagnose(item: CiIncident, state?: string): Promise<Cause> {
  const args = [item.log_excerpt, item.job_name, item.changed_files] as const;
  if (!state) return causeOf(...args);
  const key = createHash('sha256').update(JSON.stringify(args)).digest('hex');
  const path = join(state, 'cause-v1-' + key);
  const saved = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  const choices: Cause[] = ['systemic_infra', 'persistent_registry', 'transient_infra',
    'intermittent_test', 'test_failure', 'code_or_config'];
  const hit = choices.find(choice => choice === saved);
  if (hit) return hit;
  const result = await causeOf(...args);
  await mkdir(state, { recursive: true });
  await writeFile(path, result);
  return result;
}

async function triage(item: CiIncident, state?: string): Promise<IncidentTriage> {
  const cause = await diagnose(item, state);
  const evidence = await extract(item.log_excerpt, item.job_name, cause, candidates(item));
  const result = policy(item, cause, evidence);
  const team = result.classification === 'infra_hiccup' ? 'build-infra'
    : directOwner(item, evidence) ?? await resolveOwner(item.log_excerpt, item.job_name,
      item.service_ownership, item.changed_files, result.classification);
  return { ...result, owner_team: team };
}

export async function main(context: TargetContext): Promise<number> {
  const args = context.arguments;
  if (args.mode !== 'cold' && args.mode !== 'adapting') throw new Error('Expected --mode cold or adapting');
  const state = args.mode === 'adapting' ? (args['state-dir'] as string | undefined) ?? context.stateDirectory : undefined;
  const item: CiIncident = JSON.parse(await readFile(args.input as string, 'utf8'));
  const result = await context.runtime.run(() => triage(item, state));
  const json = JSON.stringify(result) + '\n';
  if (args.output) await writeFile(args.output as string, json);
  else context.io.output.write(json);
  return 0;
}
