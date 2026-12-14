/**
 * External modules: code a program calls but does not own, such as a service, a simulated world, or a store. It runs
 * in the host, outside the program's codebase. The model sees its declaration (types and doc comments, as a
 * TypeScript declaration file would give them) and can call it, but cannot read or edit its implementation.
 */
import ts from 'typescript';

export type ExternalModule = { exports: Record<string, unknown>; declaration: string };

/** Compile a TypeScript module to run in the host, and derive the declaration the model is shown. */
export function externalModule(name: string, source: string,
  requireModule?: (specifier: string) => unknown): ExternalModule {
  const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  const js = ts.transpileModule(source, { compilerOptions: options, fileName: `${name}.ts` }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  // Trusted host services may import Node builtins (for example crypto for
  // exact source hashes). TypeScript emits CommonJS require calls here.
  new Function('exports', 'module', 'require', js)(module.exports, module, requireModule);
  const declared = ts.transpileDeclaration(source, { compilerOptions: options, fileName: `${name}.ts` }).outputText;
  return { exports: module.exports, declaration: declarationNamespace(name, declared) };
}

/**
 * A module's declarations as the namespace the program reaches it by: `declare namespace board { … }`. Exported
 * declarations become members; types the module keeps to itself stay, since the members' signatures use them.
 */
export function declarationNamespace(name: string, declarations: string): string {
  const file = ts.createSourceFile(`${name}.d.ts`, declarations, ts.ScriptTarget.ES2022, true);
  const members: string[] = [];
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) continue;
    const exported = ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported && !ts.isTypeAliasDeclaration(statement) && !ts.isInterfaceDeclaration(statement)) continue;
    const text = statement.getFullText().replace(/^\s*\n/, '').replace(/\b(export\s+)?declare\s+/, '$1');
    members.push(text.split('\n').map(line => line ? `  ${line}` : line).join('\n'));
  }
  return `declare namespace ${name} {\n${members.join('\n')}\n}`;
}

/** Discover public operations on a declared interface without loading any implementation.
 * Resolve inherited and overloaded methods once, then select grants per observation. */
export function interfaceMethods(declarations: string, interfaceName: string): (grants: readonly string[]) => Record<string, string> {
  const name = 'operations.d.ts';
  const file = ts.createSourceFile(name, declarations, ts.ScriptTarget.Latest, true);
  const options = { noLib: true, noResolve: true, types: [] as string[], strict: true };
  const host: ts.CompilerHost = {
    fileExists: path => path === name, readFile: path => path === name ? declarations : undefined,
    getSourceFile: path => path === name ? file : undefined, writeFile: () => {},
    getDefaultLibFileName: () => '', getCurrentDirectory: () => '', getDirectories: () => [],
    getCanonicalFileName: path => path, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n',
  };
  const program = ts.createProgram([name], options, host);
  const error = program.getSyntacticDiagnostics(file)[0];
  if (error) throw new TypeError('Fix the interface declaration: ' + ts.flattenDiagnosticMessageText(error.messageText, ' '));
  const declaration = file.statements.find(s => ts.isInterfaceDeclaration(s) && s.name.text === interfaceName);
  if (!declaration) throw new TypeError('Declare a top-level interface named ' + interfaceName + '.');
  const checker = program.getTypeChecker();
  const methods = new Map<string, string>();
  for (const member of checker.getTypeAtLocation(declaration).getProperties()) {
    const signatures = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(member, declaration)).getCallSignatures();
    if (!signatures.length) continue;
    const doc = ts.displayPartsToString(member.getDocumentationComment(checker));
    methods.set(member.name, [doc, ...signatures.map(sig => member.name +
      checker.signatureToString(sig, declaration, ts.TypeFormatFlags.NoTruncation))].filter(Boolean).join('\n'));
  }
  return grants => Object.fromEntries([...new Set(grants)].map(key => {
    const signature = methods.get(key);
    if (!signature) throw new TypeError('Declare callable ' + key + ' on ' + interfaceName + ' before granting it.');
    return [key, signature];
  }));
}
