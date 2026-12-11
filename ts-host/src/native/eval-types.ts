/**
 * Types an eval declares for itself (`type State = …`, `interface Row { … }`), in the runtime's type language, so a
 * local annotated with one is checked and stored like any other.
 */
import ts from 'typescript';
import { markPromisedLambda, parseTypeCached, typeAliasName, type Type } from './types.js';

/**
 * The top-level type aliases and interfaces (without type parameters or heritage) that `code` declares. One the type
 * language cannot express is `unknown`: a value annotated with it is kept as it is instead of refused.
 */
export function evalTypeDeclarations(code: string): Record<string, Type> {
  const file = ts.createSourceFile('eval.ts', code, ts.ScriptTarget.ES2022, true);
  const declared: Record<string, Type> = Object.create(null);
  const namespaces = new Map<string, string>();
  const walk = (statements: ts.NodeArray<ts.Statement>, namespace = '') => {
    for (const statement of statements) {
      if (ts.isModuleDeclaration(statement) && statement.body && ts.isModuleBlock(statement.body)) {
        walk(statement.body.statements, namespace + statement.name.text + '.');
        continue;
      }
      let text: string | undefined;
      if (ts.isTypeAliasDeclaration(statement) && !statement.typeParameters) text = statement.type.getText(file);
      else if (ts.isInterfaceDeclaration(statement) && !statement.typeParameters && !statement.heritageClauses)
        text = `{ ${statement.members.map(member => member.getText(file).replace(/[;,]\s*$/, '')).join('; ')} }`;
      else continue;
      const name = namespace + statement.name.text;
      try { declared[name] = parseTypeCached(text); } catch { declared[name] = parseTypeCached('unknown'); }
      namespaces.set(name, namespace);
    }
  };
  walk(file.statements);
  // References inside a service namespace use that namespace's aliases, rather than eval-local names.
  const qualify = (type: Type, namespace: string): Type => {
    const child = (inner: Type) => qualify(inner, namespace);
    switch (type.kind) {
      case 'name': return Object.hasOwn(declared, namespace + type.name) ? { ...type, name: namespace + type.name } : type;
      case 'record': return { ...type, fields: type.fields.map(field => ({ ...field, type: child(field.type) })) };
      case 'list': case 'dict': return { ...type, element: child(type.element) };
      case 'union': return { ...type, members: type.members.map(child) };
      case 'lambda': return { ...type, params: child(type.params) as typeof type.params, returns: child(type.returns) };
      default: return type;
    }
  };
  for (const [name, namespace] of namespaces) if (namespace) declared[name] = qualify(declared[name]!, namespace);
  return declared;
}

/** `type` with the names `declared` defines replaced by their definitions, through declarations that use each other. */
export function inlineDeclaredTypes(type: Type, declared: Record<string, Type>, seen: ReadonlySet<string> = new Set()): Type {
  const inline = (inner: Type) => inlineDeclaredTypes(inner, declared, seen);
  const name = typeAliasName(type);
  if (name !== undefined) {
    const definition = Object.hasOwn(declared, name) ? declared[name] : undefined;
    return definition && !seen.has(name) ? inlineDeclaredTypes(definition, declared, new Set([...seen, name])) : type;
  }
  switch (type.kind) {
    case 'record': return { ...type, fields: type.fields.map(field => ({ ...field, type: inline(field.type) })) };
    case 'list': case 'dict': return { ...type, element: inline(type.element) };
    case 'union': case 'intersection': return { ...type, members: type.members.map(inline) };
    case 'index': case 'refined': case 'untrusted': return { ...type, base: inline(type.base) };
    case 'neuralese': return { ...type, element: inline(type.element) };
    case 'lambda': return markPromisedLambda({ ...type, params: inline(type.params) as typeof type.params, returns: inline(type.returns) }, type);
    default: return type;
  }
}
