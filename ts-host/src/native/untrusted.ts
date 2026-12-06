/**
 * Provenance of `Untrusted<T>` values (plans/REFINEMENT_TYPES.md section 4).
 *
 * A string cannot carry a hidden tag at run time, so provenance is kept the way refinement evidence is: by content. The
 * registry maps the text of every string that entered through an untrusted slot (a service result declared
 * `Untrusted<...>`, an argument or capture typed `Untrusted<...>`, `untrusted(value, source)`) to the source that first
 * produced it. The renderer shows any registered string as a quoted data block labelled with that source.
 *
 * Taint follows exact content: a string the program derives from an untrusted one (a slice, a concatenation) is a new
 * string and is not tracked here; the compiler's `untrusted-instruction` check covers the instruction side of that gap.
 * A trusted string equal to an untrusted one is shown as data too, which errs toward caution.
 */
import type { Type, TypeEnv } from './types.js';
import { isNeuraleseRef, sentinelIds, type NeuraleseRef } from './neuralese.js';

const MAX_ENTRIES = 20_000;
const MAX_CHARS = 8_000_000;

export class UntrustedRegistry {
  private readonly sources = new Map<string, string>();
  private readonly neuraleseSources = new Map<string, string>();
  private chars = 0;
  /** A registry also asks `parent`: host code marks text with `untrusted(value, source)` before any task exists. */
  constructor(private readonly parent?: UntrustedRegistry) {}

  /** The source that produced `text`, or undefined when it is not untrusted. */
  sourceOf(text: string): string | undefined { return text ? this.sources.get(text) ?? this.parent?.sourceOf(text) : undefined; }

  /** The source that produced a Neuralese block (`NeuraleseRef` or block ID), or undefined when it is not untrusted. */
  sourceOfNeuralese(refOrId: string | NeuraleseRef): string | undefined {
    const id = typeof refOrId === 'string' ? refOrId : isNeuraleseRef(refOrId) ? refOrId.$neuralese.id : '';
    return id ? this.neuraleseSources.get(id) ?? this.parent?.sourceOfNeuralese(id) : undefined;
  }

  /** Record a Neuralese block ID or reference as coming from `source`. The first source of a block is kept. */
  markNeuralese(refOrId: string | NeuraleseRef, source: string): void {
    const id = typeof refOrId === 'string' ? refOrId : isNeuraleseRef(refOrId) ? refOrId.$neuralese.id : '';
    if (!id || this.sourceOfNeuralese(id) !== undefined) return;
    this.neuraleseSources.set(id, source);
    for (const key of this.neuraleseSources.keys()) {
      if (this.neuraleseSources.size <= MAX_ENTRIES) break;
      this.neuraleseSources.delete(key);
    }
  }

  /** Record every string and Neuralese reference inside `value` as coming from `source`. The first source is kept. */
  markAll(value: unknown, source: string, depth = 0): void {
    if (typeof value === 'string') { this.add(value, source); return; }
    if (depth > 48 || !value || typeof value !== 'object') return;
    if (isNeuraleseRef(value)) { this.markNeuralese(value.$neuralese.id, source); return; }
    if (Array.isArray(value)) { for (const item of value) this.markAll(item, source, depth + 1); return; }
    if (Object.prototype.toString.call(value) !== '[object Object]') return;
    for (const item of Object.values(value)) this.markAll(item, source, depth + 1);
  }

  /** Record only Neuralese references inside `value` as coming from `source` (producer-to-consumer taint propagation). */
  markNeuraleseIn(value: unknown, source: string, depth = 0, seen = new Set<object>()): void {
    if (depth > 48 || !value || typeof value !== 'object') return;
    if (isNeuraleseRef(value)) { this.markNeuralese(value.$neuralese.id, source); return; }
    if (seen.has(value)) return;
    seen.add(value);
    try {
      if (Array.isArray(value)) { for (const item of value) this.markNeuraleseIn(item, source, depth + 1, seen); return; }
      if (Object.prototype.toString.call(value) !== '[object Object]') return;
      for (const item of Object.values(value)) this.markNeuraleseIn(item, source, depth + 1, seen);
    } finally { seen.delete(value); }
  }

  /** First untrusted source found anywhere in `value` (untrusted string, untrusted Neuralese ref, or sentinel), or undefined. */
  findUntrustedSource(value: unknown, depth = 0, seen = new Set<object>()): string | undefined {
    if (typeof value === 'string') {
      const direct = this.sourceOf(value);
      if (direct !== undefined) return direct;
      for (const id of sentinelIds(value)) {
        const blockSource = this.sourceOfNeuralese(id);
        if (blockSource !== undefined) return blockSource;
      }
      return undefined;
    }
    if (depth > 48 || !value || typeof value !== 'object') return undefined;
    if (isNeuraleseRef(value)) return this.sourceOfNeuralese(value.$neuralese.id);
    if (seen.has(value)) return undefined;
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        for (const item of Array.prototype.values.call(value)) {
          const found = this.findUntrustedSource(item, depth + 1, seen);
          if (found !== undefined) return found;
        }
        return undefined;
      }
      const tag = Object.prototype.toString.call(value);
      if (tag === '[object Map]') {
        for (const [k, v] of Map.prototype.entries.call(value)) {
          const found = this.findUntrustedSource(k, depth + 1, seen) ?? this.findUntrustedSource(v, depth + 1, seen);
          if (found !== undefined) return found;
        }
        return undefined;
      }
      if (tag === '[object Set]') {
        for (const item of Set.prototype.values.call(value)) {
          const found = this.findUntrustedSource(item, depth + 1, seen);
          if (found !== undefined) return found;
        }
        return undefined;
      }
      if (tag !== '[object Object]') return undefined;
      for (const item of Object.values(value)) {
        const found = this.findUntrustedSource(item, depth + 1, seen);
        if (found !== undefined) return found;
      }
      return undefined;
    } finally { seen.delete(value); }
  }

  /** Record the strings and Neuralese references of `value` that sit at `Untrusted<...>` positions of `type`. */
  markTyped(value: unknown, type: Type, env: TypeEnv, source: string): void {
    const walk = (item: unknown, current: Type, depth: number): void => {
      if (depth > 32 || item === undefined || item === null) return;
      let resolved: Type;
      try { resolved = env.resolve(current); } catch { return; }
      switch (resolved.kind) {
        case 'untrusted': this.markAll(item, source); return;
        case 'neuralese':
          if (containsUntrusted(resolved.element, env) && isNeuraleseRef(item)) this.markNeuralese(item.$neuralese.id, source);
          return;
        case 'refined': walk(item, resolved.base, depth + 1); return;
        case 'union': for (const member of resolved.members) walk(item, member, depth + 1); return;
        case 'list': if (Array.isArray(item)) for (const child of item) walk(child, resolved.element, depth + 1); return;
        case 'tuple': if (Array.isArray(item)) resolved.elements.forEach((el, i) => walk(item[i], el, depth + 1)); return;
        case 'dict': if (typeof item === 'object') for (const child of Object.values(item)) walk(child, resolved.element, depth + 1); return;
        case 'record':
          if (typeof item === 'object' && !Array.isArray(item))
            for (const field of resolved.fields) walk((item as Record<string, unknown>)[field.name], field.type, depth + 1);
          return;
        default: return;
      }
    };
    walk(value, type, 0);
  }

  private add(text: string, source: string): void {
    if (!text || this.sourceOf(text) !== undefined) return;
    this.sources.set(text, source);
    this.chars += text.length;
    // Oldest first: a long run does not grow the registry without bound.
    for (const key of this.sources.keys()) {
      if (this.sources.size <= MAX_ENTRIES && this.chars <= MAX_CHARS) break;
      this.sources.delete(key); this.chars -= key.length;
    }
  }
}

/** Text the host marked itself with `untrusted(value, source)`, outside any task. */
export const hostUntrusted = new UntrustedRegistry();
const scoped = new WeakMap<object, UntrustedRegistry>();
/** The registry of one execution scope (a natlang task): calls of that task share what they have seen. */
export function scopedUntrusted(scope: object): UntrustedRegistry {
  let registry = scoped.get(scope);
  if (!registry) { registry = new UntrustedRegistry(hostUntrusted); scoped.set(scope, registry); }
  return registry;
}

/** Whether `type` has an `Untrusted<...>` position anywhere (named types followed once each). */
export function containsUntrusted(type: Type, env: TypeEnv, seen = new Set<string>()): boolean {
  if (type.kind === 'untrusted') return true;
  if (type.kind === 'name') {
    if (seen.has(type.name)) return false;
    seen.add(type.name);
    const found = env.lookup(type.name);
    return !!found && containsUntrusted(found, env, seen);
  }
  switch (type.kind) {
    case 'record': return type.fields.some(field => containsUntrusted(field.type, env, seen));
    case 'list': case 'dict': case 'neuralese': return containsUntrusted(type.element, env, seen);
    case 'tuple': return type.elements.some(element => containsUntrusted(element, env, seen));
    case 'refined': return containsUntrusted(type.base, env, seen);
    case 'union': return type.members.some(member => containsUntrusted(member, env, seen));
    default: return false;
  }
}

/**
 * An untrusted string as a quoted data block: a fence longer than any run of backticks in the text, so the text cannot
 * close it, and an info line naming the source. The text is verbatim.
 */
export function untrustedBlock(text: string, source: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const label = source.replace(/[^\x20-\x7e]|`/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'outside the program';
  return `\n${fence}untrusted data from ${label}\n${text}\n${fence}\n`;
}
