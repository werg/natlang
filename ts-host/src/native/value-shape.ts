/** Exact property checks for values a sealed decision cannot inspect with tools. No getters are evaluated. */
export function decisionInputError(label: string, reason: string): Error {
  return new Error(`decision-input-unrepresentable: ${label} ${reason}; pass a complete representable value or use a tool-capable function.`);
}

/** Own enumerable data fields represented by a literal or by an explicit payload schema. */
export function requireDataProperties(value: object, label: string, allowed?: readonly PropertyKey[],
  _hidden: readonly PropertyKey[] = [], invalid = decisionInputError): readonly string[] {
  const keys = Object.keys(value);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && !('value' in descriptor))
      throw invalid(label, 'contains accessor properties that its representation would omit');
    if (allowed && !allowed.includes(key))
      throw invalid(label, 'contains extra properties that its representation would omit');
  }
  return keys;
}

/** Ordinary records and TypeScript class DTOs (non-record host built-ins are handled separately). */
export function requirePlainRecordPrototype(value: object, label: string, invalid = decisionInputError): void {
  if (Object.prototype.toString.call(value) !== '[object Object]')
    throw invalid(label, 'has a non-record object type whose representation would omit data');
}
