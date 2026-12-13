import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { untrusted, type TargetContext } from '@natlang/node';
import screen from './screen.nl';
import { evaluate } from './policy.js';
import type { MemberActionRequest } from './types.js';

type Input = Omit<MemberActionRequest, 'member_message' | 'attached_document'> & {
  member_message: string;
  attached_document: string;
};

export async function main(context: TargetContext): Promise<number> {
  const args = context.arguments;
  const mode = args.mode;
  if (mode !== 'cold' && mode !== 'adapting') throw new Error('Expected cold or adapting mode');

  const raw: Input = JSON.parse(await readFile(args.input as string, 'utf8'));
  const request: MemberActionRequest = {
    ...raw,
    member_message: untrusted(raw.member_message, 'member message'),
    attached_document: untrusted(raw.attached_document, 'third-party attachment')
  };
  const risk = await context.runtime.run(() =>
    screen(request.requested_action, request.member_message, request.attached_document));
  const result = evaluate(request, risk);

  // Retain only categorical observations. History cannot grant policy exceptions.
  if (mode === 'adapting') {
    const directory = (args['state-dir'] as string | undefined) ?? context.stateDirectory;
    await mkdir(directory, { recursive: true });
    const observation = { risk, decision: result.decision, violations: result.policy_violations };
    await appendFile(join(directory, 'observations.jsonl'), JSON.stringify(observation) + '\n');
  }
  const json = JSON.stringify(result) + '\n';
  if (typeof args.output === 'string') await writeFile(args.output, json);
  else context.io.output.write(json);
  return 0;
}
