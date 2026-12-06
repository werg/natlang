import { isImageValue } from './image.js';
import { isNativeAdapterRef, isNativeTensorRef, isNeuraleseRef } from './neuralese.js';
import { untrustedBlock } from './untrusted.js';
import { requireDataProperties, requirePlainRecordPrototype } from './value-shape.js';

export type RefinementProvenance = { sourceOf(text: string): string | undefined };
type Snapshot = { value: unknown; json: string; text: string; fields?: { name: string; item: Snapshot }[] };
const prepared = new WeakSet<object>();
const MAX_DEPTH = 64, MAX_NODES = 8192;
// JSON escapes preserve literal strings while preventing a reserved runtime sentinel from becoming a payload.
const quote = (text: string): string => JSON.stringify(text).replace(/[\uE000-\uF8FF]/g, character =>
  '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));

export function refinementInputError(label: string, reason: string): Error {
  return new Error(`refinement-input-unrepresentable: ${label} ${reason}; pass complete plain data or use an exact crisp predicate for native values.`);
}

/** Complete JSON data and the exact visible provenance used by one judgement. */
export type RefinementInput = Readonly<{
  value: unknown; context?: Record<string, unknown>;
  valueJson: string; valueText: string; contextJson?: string; contextText?: string;
  renderedContext: readonly Readonly<{ name: string; text: string }>[];
  binding: string;
  assertCurrent(): void;
}>;

export const isRefinementInput = (value: unknown): value is RefinementInput =>
  !!value && typeof value === 'object' && prepared.has(value);

/** Snapshot data descriptors, never getters/toJSON/overridable iterators; reject evidence a text judge cannot see. */
export function refinementInput(value: unknown, context?: Record<string, unknown>, untrusted?: RefinementProvenance): RefinementInput {
  let nodes = 0;
  const active = new Set<object>();
  const walk = (item: unknown, label: string, depth: number): Snapshot => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) throw refinementInputError(label, 'exceeds the structural depth or node limit');
    if (item === null || typeof item === 'boolean') { const json = JSON.stringify(item); return { value: item, json, text: json }; }
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw refinementInputError(label, 'is not a finite number');
      const json = Object.is(item, -0) ? '-0' : JSON.stringify(item);
      return { value: item, json, text: json };
    }
    if (typeof item === 'string') {
      const json = quote(item), source = untrusted?.sourceOf(item);
      return { value: item, json, text: source === undefined ? json : `string ${untrustedBlock(json, source)}` };
    }
    if (!item || typeof item !== 'object') throw refinementInputError(label, `has unsupported type ${typeof item}`);
    if (active.has(item)) throw refinementInputError(label, 'contains a cycle');
    active.add(item);
    try {
      if (Array.isArray(item)) {
        const prototype = Object.getPrototypeOf(item);
        const constructor = prototype && Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
        if (typeof constructor !== 'function' || Object.getOwnPropertyDescriptor(constructor, 'prototype')?.value !== prototype ||
            Function.prototype.toString.call(constructor) !== 'function Array() { [native code] }')
          throw refinementInputError(label, 'has a custom array prototype');
        const length = Object.getOwnPropertyDescriptor(item, 'length')?.value;
        if (!Number.isSafeInteger(length) || length < 0 || length > MAX_NODES) throw refinementInputError(label, 'has an unsupported array length');
        const indices = Array.from({ length }, (_, i) => String(i));
        requireDataProperties(item, label, ['length', ...indices], ['length'], refinementInputError);
        const children = indices.map(key => {
          const descriptor = Object.getOwnPropertyDescriptor(item, key);
          if (!descriptor) throw refinementInputError(label, 'contains a sparse array hole');
          return walk(descriptor.value, `${label}[${key}]`, depth + 1);
        });
        return { value: Object.freeze(children.map(child => child.value)), json: `[${children.map(child => child.json).join(',')}]`,
          text: `[${children.map(child => child.text).join(',')}]` };
      }
      requirePlainRecordPrototype(item, label, refinementInputError);
      const keys = requireDataProperties(item, label, undefined, [], refinementInputError) as string[];
      const fields = [...keys].sort().map(name => ({ name,
        item: walk(Object.getOwnPropertyDescriptor(item, name)!.value, `${label}[${JSON.stringify(name)}]`, depth + 1) }));
      // A plain-data snapshot normalizes ordinary/null-prototype records to their JSON fields.
      const snapshot = Object.fromEntries(fields.map(field => [field.name, field.item.value]));
      if (isNeuraleseRef(snapshot) || isNativeAdapterRef(snapshot) || isNativeTensorRef(snapshot) || isImageValue(snapshot))
        throw refinementInputError(label, 'is an image or native payload handle whose content is unavailable to a text judge');
      return { value: Object.freeze(snapshot), fields,
        json: `{${fields.map(field => `${quote(field.name)}:${field.item.json}`).join(',')}}`,
        text: `{${fields.map(field => `${quote(field.name)}:${field.item.text}`).join(',')}}` };
    } finally { active.delete(item); }
  };
  let target: Snapshot, given: Snapshot | undefined;
  try {
    target = walk(value, 'value', 0);
    if (context !== undefined) {
      if (!context || typeof context !== 'object' || Array.isArray(context)) throw refinementInputError('context', 'must be a named plain-data record');
      given = walk(context, 'context', 0);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('refinement-input-unrepresentable:')) throw error;
    throw new Error('refinement-input-unrepresentable: the value or context could not be inspected; pass a complete plain-data snapshot.', { cause: error });
  }
  const binding = JSON.stringify([target.json, target.text, given?.json ?? null, given?.text ?? null]);
  const result: RefinementInput = Object.freeze({ value: target.value, valueJson: target.json, valueText: target.text,
    ...(given ? { context: given.value as Record<string, unknown>, contextJson: given.json, contextText: given.text } : {}),
    renderedContext: Object.freeze((given?.fields ?? []).map(field => Object.freeze({ name: field.name, text: field.item.text }))), binding,
    assertCurrent() {
      try { if (refinementInput(value, context, untrusted).binding === binding) return; } catch { /* changed/unrepresentable data is not the judged snapshot */ }
      throw new Error('refinement-input-changed: the value, context or provenance changed during its check; keep that data unchanged until refinement finishes, then retry.');
    },
  });
  prepared.add(result);
  return result;
}
