/** Exact property checks for values a sealed decision cannot inspect with tools. No getters are evaluated. */
export function decisionInputError(label: string, reason: string): Error {
  return new Error(`decision-input-unrepresentable: ${label} ${reason}; pass a complete representable value or use a tool-capable function.`);
}

/** Own data fields represented by a literal or by an explicit payload schema. */
export function requireDataProperties(value: object, label: string, allowed?: readonly PropertyKey[],
  hidden: readonly PropertyKey[] = [], invalid = decisionInputError): readonly PropertyKey[] {
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (!('value' in descriptor) || (!descriptor.enumerable && !hidden.includes(key)) ||
        (allowed ? !allowed.includes(key) : typeof key !== 'string'))
      throw invalid(label, 'contains hidden, symbolic, accessor or extra properties that its representation would omit');
  }
  return keys;
}

/** A genuine Object.prototype from any realm, or no prototype; a custom parent may carry omitted evidence. */
export function requirePlainRecordPrototype(value: object, label: string, invalid = decisionInputError): void {
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null) return;
  const constructor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  if (Object.getPrototypeOf(prototype) !== null || typeof constructor !== 'function' ||
      Object.getOwnPropertyDescriptor(constructor, 'prototype')?.value !== prototype ||
      Function.prototype.toString.call(constructor) !== 'function Object() { [native code] }')
    throw invalid(label, 'has a custom record prototype whose inherited evidence has no complete literal');
}
