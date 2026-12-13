import { readFile, writeFile } from 'node:fs/promises';
import type { TargetContext } from '@natlang/node';
import type { InvoiceDecision, InvoicePacket } from './types.js';
import { match } from './match.js';
import vendor from './vendor.nl';
import receipt from './receipt.nl';
import cause from './cause.nl';
import service from './service.nl';

import { decideInvoice } from './policy.js';

export function triage(p: InvoicePacket): Promise<InvoiceDecision> {
  return decideInvoice(p, match(p), { vendor, receipt, cause, service });
}

export async function main(context: TargetContext): Promise<number> {
  const { input, output, mode } = context.arguments;
  if (mode !== 'cold' && mode !== 'adapting') throw new Error('Expected cold or adapting mode');
  const packet: InvoicePacket = JSON.parse(await readFile(input as string, 'utf8'));
  const decision = await context.runtime.run(() => triage(packet));
  const json = JSON.stringify(decision) + '\n';
  if (typeof output === 'string') await writeFile(output, json);
  else context.io.output.write(json);
  return 0;
}
