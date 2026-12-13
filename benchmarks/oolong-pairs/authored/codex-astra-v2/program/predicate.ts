import type { Category, CountRule, Predicate } from './types.js';
import { dayKey, type Row } from './records.js';

export const categories: Category[] = ['description and abstract concept', 'entity', 'human being',
  'numeric value', 'location', 'abbreviation'];

export function category(value: unknown): Category {
  if (!categories.includes(value as Category)) throw new Error(`Invalid category: ${value}`);
  return value as Category;
}

export function validate(query: Predicate) {
  if (!Array.isArray(query.first) || !query.first.length || !Array.isArray(query.other)
      || !Array.isArray(query.dates)) throw new Error('Invalid pair requirements');
  for (const rule of [...query.first, ...query.other]) {
    if (!Array.isArray(rule.categories) || !rule.categories.length ||
        new Set(rule.categories).size !== rule.categories.length ||
        !['at least', 'exactly'].includes(rule.comparison) ||
        !Number.isSafeInteger(rule.count) || rule.count < 0) throw new Error('Invalid count requirement');
    rule.categories.forEach(category);
  }
  const dates = query.dates.map(rule => {
    category(rule.category);
    if (!['before', 'after'].includes(rule.direction)) throw new Error('Invalid date comparison');
    return { ...rule, cutoff: dayKey(rule.date) };
  });
  return { ...query, dates };
}

type Stats = Map<Category, { count: number; min: number; max: number }>;

export function indexUsers(rows: Row[], labels: Map<string, Category>) {
  const users = new Map<bigint, Stats>();
  for (const {id, day, text} of rows) {
    const label = category(labels.get(text));
    const stats: Stats = users.get(id) ?? new Map();
    const bucket = stats.get(label) ?? { count: 0, min: day, max: day };
    bucket.count++;
    bucket.min = Math.min(bucket.min, day);
    bucket.max = Math.max(bucket.max, day);
    stats.set(label, bucket);
    users.set(id, stats);
  }
  return users;
}

function qualifies(stats: Stats, rules: CountRule[]) {
  return rules.every(rule => {
    const total = rule.categories.reduce((n, c) => n + (stats.get(c)?.count ?? 0), 0);
    return rule.comparison === 'exactly' ? total === rule.count : total >= rule.count;
  });
}

export function* pairs(users: Map<bigint, Stats>, query: ReturnType<typeof validate>) {
  const candidates = [];
  for (const [id, stats] of users) {
    const allowed = query.dates.every(({category, direction, cutoff}) => {
      const bucket = stats.get(category);
      return !bucket || (direction === 'after' ? bucket.min > cutoff : bucket.max < cutoff);
    });
    if (!allowed) continue;
    const first = qualifies(stats, query.first);
    const other = query.other.length ? qualifies(stats, query.other) : first;
    if (first || other) candidates.push({id, first, other});
  }
  candidates.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // For a single-role user, visit only later users who satisfy the opposite role.
  // A dual-role user can pair with every later candidate, each exactly once.
  const firstIds = candidates.filter(c => c.first).map(c => c.id);
  const otherIds = candidates.filter(c => c.other).map(c => c.id);
  const allIds = candidates.map(c => c.id);
  let firstSeen = 0, otherSeen = 0;
  for (const [i, a] of candidates.entries()) {
    if (a.first) firstSeen++;
    if (a.other) otherSeen++;
    const partners = a.first && a.other ? allIds : a.first ? otherIds : firstIds;
    const start = a.first && a.other ? i + 1 : a.first ? otherSeen : firstSeen;
    for (let j = start; j < partners.length; j++) yield `(${a.id}, ${partners[j]})\n`;
  }
}
