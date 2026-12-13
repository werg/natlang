// Small controlled grammar for running fixture tests with --mock-labels only.
import { category } from './predicate.js';
import type { CountRule, DateRule, Predicate } from './types.js';

function label(text: string) {
  return category(text.trim().replace(/^(?:a|an|the) /, '').replace(/['"]/g, ''));
}

function counts(text: string): CountRule[] {
  const words = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
  return text.split(/,? and (?=at least |exactly )/).map(clause => {
    const m = /^(at least|exactly) (\w+) instances? (?:with|of|that (?:is|are)) (.+)$/.exec(clause);
    if (!m) throw new Error(`Unsupported offline count: ${clause}`);
    const count = /^\d+$/.test(m[2]!) ? Number(m[2]) : words.indexOf(m[2]!);
    return { comparison: m[1] as CountRule['comparison'], count,
      categories: m[3]!.split(/, (?:or )?| or /).map(label) };
  });
}

export function offlineQuery(text: string): Predicate {
  const match = /\b(both users have|one user has) ([^.!?]+)/.exec(text.toLowerCase().replace(/\s+/g,' '));
  if (!match) throw new Error('Unsupported offline query');
  const [roles, ...limits] = match[2]!.split(/,? and all instances /);
  const dates: DateRule[] = limits.map(limit => {
    const m = /^(?:that are |with )(.+?) for both users must be (before|after) (.+)$/.exec(limit);
    if (!m) throw new Error(`Unsupported offline date: ${limit}`);
    return { category: label(m[1]!), direction: m[2] as DateRule['direction'], date: m[3]! };
  });
  const parts = roles!.split(/,? and (?:the )?other user has /);
  if (parts.length !== (match[1] === 'both users have' ? 1 : 2)) throw new Error('Invalid roles');
  return { first: counts(parts[0]!), other: parts[1] ? counts(parts[1]) : [], dates };
}
