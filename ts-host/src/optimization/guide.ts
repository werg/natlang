import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';

export const audiences = ['user', 'author', 'developer'] as const;
export type Audience = (typeof audiences)[number];

export function guide(audience: Audience) {
  if (!audiences.includes(audience)) throw Error('Choose user, author or developer.');
  const path = `guides/${audience}.nl` as const;
  const source = AUTHORED_IMPROVER[path];
  return {
    instructions: source.slice(source.indexOf('\n---\n') + 5).trim(),
    async advise({ goal, evidence = null }: { goal: string; evidence?: unknown }) {
      if (typeof goal !== 'string' || !goal.trim()) throw Error('Supply a goal in ordinary words.');
      return loadVirtualNatlang({ [path]: source }, path)(goal, evidence);
    },
  };
}
