/** Only projections enter the semantic function. Resolve the answer against the same snapshot. */
export type ReferenceResult<T> =
  { kind: 'selected'; index: number; value: T } | { kind: 'missing' | 'ambiguous'; indices: number[] };

export async function selectReference<T, V>(
  candidates: readonly T[],
  view: (candidate: T) => V,
  matches: (value: V, index: number) => Promise<boolean>,
): Promise<ReferenceResult<T>> {
  const snapshot = [...candidates];
  const visible = snapshot.map((item) => view(item));
  const indices: number[] = [];
  for (const [index, value] of visible.entries()) {
    const verdict = await matches(value, index);
    if (typeof verdict !== 'boolean') throw Error('Return a boolean for each visible candidate.');
    if (verdict) indices.push(index);
  }
  if (indices.length !== 1) return { kind: indices.length ? 'ambiguous' : 'missing', indices };
  const index = indices[0]!;
  return { kind: 'selected', index, value: snapshot[index]! };
}

/** Bind extracted roles without accepting invented or inaccessible references. */
export function bindRoles<T, K extends string>(
  visible: readonly T[],
  roles: Record<K, number | null>,
): Record<K, T | null> {
  return Object.fromEntries(
    Object.entries<number | null>(roles).map(([role, index]) => {
      if (index === null) return [role, null];
      if (!Number.isSafeInteger(index) || index < 0 || index >= visible.length)
        throw Error('Use an index in the visible list or null.');
      return [role, visible[index]];
    }),
  ) as Record<K, T | null>;
}

/** Content for a factual reply must be copied from an admitted source. */
export function bindQuotation(source: string, excerpt: string) {
  if (!excerpt.trim()) return null;
  const tokens = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const needle = tokens(excerpt),
    haystack = tokens(source);
  if (!needle.length) return null;
  const index = haystack.findIndex((_, start) => needle.every((word, i) => word === haystack[start + i]));
  if (index < 0) return null;
  return { words: haystack.slice(index, index + needle.length), start: index };
}

/** One observer's admitted history. The caller supplies stable fact identities and observation clocks.
 * Equal times retain input order, so a newest-first event log resolves same-tick updates by sequence. */
export function evidenceAt<T, K>(
  rows: readonly T[],
  asOf: number,
  describe: (row: T) => { key: K; observed: number; source?: string },
) {
  if (!Number.isFinite(asOf)) throw Error('Use a finite observation cutoff.');
  const entries = rows.map((row) => ({ row, ...describe(row) }));
  if (entries.some((e) => !Number.isFinite(e.observed)))
    throw Error('Provide the time this observer learned each fact.');
  const known = entries.filter((e) => e.observed <= asOf).sort((a, b) => b.observed - a.observed);
  const latest = new Map<K, T>(),
    sources = new Map<K, Set<string>>();
  for (const entry of known) {
    if (!latest.has(entry.key)) latest.set(entry.key, entry.row);
    if (entry.source) {
      const group = sources.get(entry.key) ?? new Set<string>();
      group.add(entry.source);
      sources.set(entry.key, group);
    }
  }
  return { history: known.map((e) => e.row), latest, sources };
}
