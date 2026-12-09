/**
 * TypeScript to JavaScript for eval code, shared by every platform. A platform contributes only a realm to run the
 * result in (native/realm.ts); nothing here depends on one.
 */
import ts from 'typescript';
import { PRELUDE } from './prelude.generated.js';

/** The helpers the crisp prelude (prelude.js) defines in every eval compiled here; `_`-prefixed ones are internal. */
export const PRELUDE_BINDINGS: readonly string[] = [...PRELUDE.matchAll(/^const ([A-Za-z$][\w$]*) =/gm)].map(match => match[1]!);
import { instrumentMemoryChecks } from './eval-memory.js';

export type EvalCompileOptions = {
  /** The code is the body of a function (it may `return`) rather than a program whose completion value is its result. */
  body: boolean;
  /** The body may `await` (an async function). */
  asyncBody?: boolean;
  /**
   * Package imports are lowered to `__natlang_import(specifier)` calls (static and dynamic); this validates each
   * specifier and throws for one the eval may not import. Without it imports are left as written and fail to run.
   */
  imports?: (specifier: string) => void;
  /**
   * `await x` becomes `(await __natlang_bindAwait(x))()`, which restores the natlang task after the await. For platforms
   * whose context store cannot follow promises (browsers); the realm must bind `__natlang_bindAwait`.
   */
  restoreAfterAwait?: boolean;
  /**
   * Every loop iteration and function body calls `__natlang_memory()`, the evaluation's memory guard
   * (native/eval-memory.ts); the realm must bind it.
   */
  memoryChecks?: boolean;
};

/** The name a compiled body function has; the realm body calls it. */
const BODY_FUNCTION = '__natlang_body';

function lowerStaticImports(source: string, validateImport: (specifier: string) => void): string {
  const file = ts.createSourceFile('imports.ts', source, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      if (!ts.isStringLiteral(node.moduleSpecifier)) throw new Error('Package import must use a string literal');
      validateImport(node.moduleSpecifier.text);
      const clause = node.importClause;
      const call = `await __natlang_import(${node.moduleSpecifier.getText(file)})`;
      const fields: string[] = [];
      let text = '';
      const typeOnlyBindings = clause?.namedBindings && ts.isNamedImports(clause.namedBindings)
        && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(binding => binding.isTypeOnly);
      if (!clause?.isTypeOnly && !(typeOnlyBindings && !clause?.name)) {
        if (clause?.name) fields.push(`default: ${clause.name.text}`);
        const bindings = clause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) for (const binding of bindings.elements)
          if (!binding.isTypeOnly) fields.push(`${binding.propertyName?.text ?? binding.name.text}: ${binding.name.text}`);
        if (fields.length) text += `const { ${fields.join(', ')} } = ${call};`;
        if (bindings && ts.isNamespaceImport(bindings)) text += `const ${bindings.name.text} = ${call};`;
        if (!text) text = `${call};`;
      }
      edits.push({ start: node.getStart(file), end: node.end, text });
    } else ts.forEachChild(node, visit);
  };
  visit(file);
  for (const edit of edits.sort((a, b) => b.start - a.start)) source = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  return source;
}

/** Browsers have no async context: restore the natlang task frame after every await in eval code. */
const restoreAfterAwait: ts.TransformerFactory<ts.SourceFile> = context => file => {
  const f = context.factory;
  const visit: ts.Visitor = node => ts.isAwaitExpression(node) ?
    f.createCallExpression(f.createParenthesizedExpression(f.createAwaitExpression(f.createCallExpression(
      f.createIdentifier('__natlang_bindAwait'), undefined, [ts.visitNode(node.expression, visit) as ts.Expression]))), undefined, []) :
    ts.visitEachChild(node, visit, context);
  return ts.visitNode(file, visit) as ts.SourceFile;
};

const lowerImportCalls: ts.TransformerFactory<ts.SourceFile> = context => root => {
  const visit: ts.Visitor = node => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      return ts.factory.updateCallExpression(node, ts.factory.createIdentifier('__natlang_import'), undefined,
        node.arguments.map(arg => ts.visitNode(arg, visit) as ts.Expression));
    return ts.visitEachChild(node, visit, context);
  };
  return ts.visitNode(root, visit) as ts.SourceFile;
};

/**
 * If a snippet's final statement is a bare `{ ... }` that JS/TS parses as a BlockStatement (or fails to parse as one)
 * even though parenthesizing it yields a valid ObjectLiteralExpression (for example `const a = 1;\n{ a, b }` or
 * `const a = 1;\n{ a: 1, b: 2 }`), parenthesize that trailing object literal so it evaluates as an object value.
 * Real statement blocks such as `{ const x = 1; }`, `{ x = 1 }`, or `{ foo(); }` are left untouched.
 */
export function parenthesizeTrailingObjectLiteral(source: string): string {
  const prefix = 'async function __natlang_probe() {\n';
  const wrapped = `${prefix}${source}\n}`;
  const file = ts.createSourceFile('probe.ts', wrapped, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const fn = file.statements.find(ts.isFunctionDeclaration);
  if (!fn?.body) return source;
  const statements = fn.body.statements;
  let index = statements.length - 1;
  while (index >= 0 && ts.isEmptyStatement(statements[index]!)) index--;
  const last = index >= 0 ? statements[index] : undefined;
  if (!last || !ts.isBlock(last)) return source;
  const rawStart = last.getStart(file) - prefix.length;
  const rawEnd = last.getEnd() - prefix.length;
  if (rawStart < 0 || rawEnd > source.length || rawEnd <= rawStart) return source;
  const blockText = source.slice(rawStart, rawEnd);
  if (!blockText.startsWith('{') || !blockText.endsWith('}')) return source;
  const objFile = ts.createSourceFile('obj.ts', `(${blockText})`, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const objDiags = (objFile as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics ?? [];
  if (objDiags.length || objFile.statements.length !== 1) return source;
  const only = objFile.statements[0]!;
  if (!ts.isExpressionStatement(only) || !ts.isParenthesizedExpression(only.expression) ||
      !ts.isObjectLiteralExpression(only.expression.expression)) return source;
  const hasCoverInitializer = (node: ts.Node): boolean => {
    if (ts.isFunctionLike(node) || (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)) return false;
    if (ts.isShorthandPropertyAssignment(node) && node.objectAssignmentInitializer !== undefined) return true;
    return ts.forEachChild(node, hasCoverInitializer) ?? false;
  };
  if (hasCoverInitializer(only.expression.expression)) return source;
  const before = source.slice(0, rawStart).trimEnd();
  const sep = before.length > 0 && !before.endsWith(';') ? ';' : '';
  return `${source.slice(0, rawStart)}${sep}(${blockText})${source.slice(rawEnd)}`;
}

/** Whether an error is an internal TypeScript compiler assertion (such as `Debug Failure. ...`). */
export function isTypeScriptInternalError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = `${error.message}\n${error.stack ?? ''}`;
  return /\bDebug Failure\b/.test(error.message) ||
    (error.name === 'Error' && /\bDebug\.fail\b|\bDebug\.assert/.test(text));
}

export const TYPESCRIPT_INTERNAL_SYNTAX_MESSAGE =
  'Invalid TypeScript syntax in eval snippet; simplify or fix the syntax and try again.';

/** The JavaScript for `code`. A body is a function declaration; call `evalRealmBody` for what a realm runs. */
export function compileEval(code: string, options: EvalCompileOptions): string {
  let result: ts.TranspileOutput;
  try {
    let source = options.body ? `${options.asyncBody ? 'async ' : ''}function ${BODY_FUNCTION}() {\n${code}\n}` :
      parenthesizeTrailingObjectLiteral(code);
    // Reparse lowered imports before TS binding; otherwise TS rewrites uses to removed import aliases.
    if (options.imports) source = lowerStaticImports(source, options.imports);
    if (options.memoryChecks) source = instrumentMemoryChecks(source);
    result = ts.transpileModule(source, {
      fileName: 'natlang-eval.ts', reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, isolatedModules: true, removeComments: false },
      transformers: { before: [...(options.imports ? [lowerImportCalls] : []), ...(options.restoreAfterAwait ? [restoreAfterAwait] : [])] },
    });
  } catch (error) {
    if (isTypeScriptInternalError(error))
      throw Object.assign(new SyntaxError(`typescript-syntax: ${TYPESCRIPT_INTERNAL_SYNTAX_MESSAGE}`), { code: 'typescript-syntax' });
    throw error;
  }
  const errors = (result.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new SyntaxError('TypeScript: ' + errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '));
  return result.outputText;
}

/**
 * The strict-mode function body a realm runs for compiled eval code: the prelude, the code, and its result (the body
 * function's, or the program's completion value). The names a realm binds around it are `self`, `__live`,
 * `__natlang_import`, `console`, with `restoreAfterAwait` `__natlang_bindAwait`, and with `memoryChecks` `__natlang_memory`.
 */
export function evalRealmBody(compiled: string, body: boolean): string {
  return body ? `${PRELUDE}\n${compiled}\nreturn ${BODY_FUNCTION}();` : `${PRELUDE}\nreturn eval(${JSON.stringify(`"use strict";\n${compiled}`)});`;
}
