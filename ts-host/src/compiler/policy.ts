import ts from 'typescript';
import { spanOf, type NatlangDiagnostic } from './inline.js';

/**
 * Source policy for callable-folder TypeScript, `natlang.d/`, and lambda `eval`.
 *
 * The checks are syntactic so they run without a type checker. Supported `for ... of` sources
 * are enforced by a runtime guard that the lowering inserts; native `for ... in` keeps JavaScript's
 * enumerable string-key semantics. A checker, when present, only adds earlier diagnostics.
 * Ordinary application TypeScript is not subject to this policy.
 */
export type PolicyOptions = {
  displayPath?: (file: ts.SourceFile) => string;
  /** Optional checker for static array checks and cross-file call resolution. */
  checker?: ts.TypeChecker;
  /** Allow `import(...)` expressions (package imports in eval are tracked by the workspace). */
  allowDynamicImport?: boolean;
};

const COMPARATORS = new Set([ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken]);
const GROWING_METHODS = new Set(['push', 'unshift', 'splice', 'concat']);
const ITERATOR_SYMBOLS = new Set(['iterator', 'asyncIterator']);
/** Names of the global object, through which a global such as `setInterval` can also be reached. */
const GLOBALS = new Set(['globalThis', 'window', 'self', 'global']);
const ITERATOR_REFUSAL = 'Defining iterators is not available here; build an array, or use `iterateOn` for an open-ended sequence.';

/** An identifier that names a property or a declaration rather than referring to a binding. */
function isNameOnly(node: ts.Identifier): boolean {
  const parent = node.parent;
  return ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) ||
    ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodSignature(parent)) && parent.name === node) ||
    ((ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent)) && parent.name === node);
}

/**
 * What a function's recursion guard compares when the function runs again inside itself: `this` for methods and
 * function expressions, then each parameter, a destructured one as the names it binds (spec: Iteration and termination).
 */
export function guardArguments(node: ts.SignatureDeclaration): string[] {
  const names: string[] = [];
  const bind = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) names.push(name.text);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name);
  };
  if (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
      ts.isFunctionExpression(node)) names.push('this');
  for (const parameter of node.parameters) if (!(ts.isIdentifier(parameter.name) && parameter.name.text === 'this')) bind(parameter.name);
  return names;
}

/**
 * Whether a function's own body can call anything: a call, `new`, a tagged template, `await`, `yield` or `for await`
 * outside nested functions. A function that cannot call cannot re-enter itself through anything but implicit
 * synchronous invocations (getters, `valueOf`), whose cycles end at the engine's stack limit, so it needs no
 * recursion guard.
 */
export function makesCalls(node: ts.SignatureDeclaration): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(child) || ts.isNewExpression(child) || ts.isTaggedTemplateExpression(child) ||
        ts.isAwaitExpression(child) || ts.isYieldExpression(child) || ts.isDecorator(child) ||
        (ts.isForOfStatement(child) && child.awaitModifier)) { found = true; return; }
    if (ts.isFunctionLike(child)) {
      // A nested function is only created here; its parameter defaults and computed names still run here.
      for (const parameter of child.parameters) if (parameter.initializer) visit(parameter.initializer);
      if (child.name && ts.isComputedPropertyName(child.name)) visit(child.name);
      return;
    }
    ts.forEachChild(child, visit);
  };
  for (const parameter of node.parameters) if (parameter.initializer) visit(parameter.initializer);
  const body = (node as ts.FunctionLikeDeclaration).body;
  if (body) visit(body);
  return found;
}

/** A stream from `iterateOn(...).streamUntil(...)`. */
export function isIterationStream(expression: ts.Expression, checker?: ts.TypeChecker): boolean {
  let current: ts.Expression = expression;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  if (checker) {
    const type = checker.getTypeAtLocation(current);
    if (type.getProperty('__natlangIterationStream')) return true;
  }
  return ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression) &&
    current.expression.name.text === 'streamUntil';
}

/** Names a statement declares for its own scope: a loop's `let i`, a block's or a function's declarations and parameters. */
function ownDeclarations(node: ts.Node): string[] {
  const names: string[] = [];
  const bind = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) names.push(name.text);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name);
  };
  const list = (declarations: ts.Node | undefined): void => {
    if (declarations && ts.isVariableDeclarationList(declarations)) for (const declaration of declarations.declarations) bind(declaration.name);
  };
  if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) list(node.initializer);
  else if (ts.isBlock(node)) { for (const statement of node.statements) if (ts.isVariableStatement(statement)) list(statement.declarationList); }
  else if (ts.isFunctionLike(node)) for (const parameter of node.parameters) bind(parameter.name);
  else if (ts.isCatchClause(node) && node.variableDeclaration) bind(node.variableDeclaration.name);
  return names;
}

/** The outer names a statement assigns; a name an inner scope declares again (a nested `for (let i ...)`) is another variable. */
function assignedIdentifiers(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (child: ts.Node, shadowed: ReadonlySet<string>): void => {
    const own = ownDeclarations(child);
    if (own.length) shadowed = new Set([...shadowed, ...own]);
    let target: ts.Expression | undefined;
    if (ts.isBinaryExpression(child) && child.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        child.operatorToken.kind <= ts.SyntaxKind.LastAssignment) target = child.left;
    if ((ts.isPrefixUnaryExpression(child) || ts.isPostfixUnaryExpression(child)) &&
        (child.operator === ts.SyntaxKind.PlusPlusToken || child.operator === ts.SyntaxKind.MinusMinusToken)) target = child.operand;
    if (target && ts.isIdentifier(target) && !shadowed.has(target.text)) names.add(target.text);
    ts.forEachChild(child, next => visit(next, shadowed));
  };
  visit(node, new Set());
  return names;
}

function grownReceivers(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression) &&
        GROWING_METHODS.has(child.expression.name.text)) {
      let root: ts.Expression = child.expression.expression;
      while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root)) root = root.expression;
      if (ts.isIdentifier(root)) names.add(root.text);
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

function rootIdentifier(expression: ts.Expression): string | undefined {
  let root = expression;
  while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root) || ts.isParenthesizedExpression(root))
    root = root.expression;
  return ts.isIdentifier(root) ? root.text : undefined;
}

/** Resolve a const numeric literal declared earlier in the same lexical statement list. */
function constNumericLiteralBefore(node: ts.ForStatement, name: string): number | undefined {
  const list = node.parent;
  if (!ts.isBlock(list) && !ts.isSourceFile(list)) return;
  const loopIndex = list.statements.indexOf(node);
  if (loopIndex < 0) return;
  for (let i = loopIndex - 1; i >= 0; i--) {
    const statement = list.statements[i]!;
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
      if (!(statement.declarationList.flags & ts.NodeFlags.Const) || !declaration.initializer ||
          !ts.isNumericLiteral(declaration.initializer)) return;
      const value = Number(declaration.initializer.text.replaceAll('_', ''));
      return Number.isFinite(value) && value > 0 ? value : undefined;
    }
  }
  return;
}

/** Locate the one canonical counter comparison in a bounded condition, optionally joined to an early-exit guard. */
export function finiteCounterComparison(condition: ts.Expression | undefined, counter: string):
  { comparison: ts.BinaryExpression; guard?: ts.Expression } | undefined {
  const unwrapped = (expression: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    return expression;
  };
  const isCounterComparison = (expression: ts.Expression): expression is ts.BinaryExpression => {
    const candidate = unwrapped(expression);
    return ts.isBinaryExpression(candidate) && COMPARATORS.has(candidate.operatorToken.kind) &&
      ((ts.isIdentifier(candidate.left) && candidate.left.text === counter) !==
        (ts.isIdentifier(candidate.right) && candidate.right.text === counter));
  };
  if (!condition) return;
  const root = unwrapped(condition);
  if (isCounterComparison(root)) return { comparison: unwrapped(root) as ts.BinaryExpression };
  if (!ts.isBinaryExpression(root) || root.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return;
  const left = isCounterComparison(root.left);
  const right = isCounterComparison(root.right);
  if (!left && !right) return;
  // Two comparisons of the counter: the first bounds the loop and the second is an extra exit (`i < n && i < m`).
  if (left && right) return { comparison: unwrapped(root.left) as ts.BinaryExpression, guard: root.right };
  return left ? { comparison: unwrapped(root.left) as ts.BinaryExpression, guard: root.right } :
    { comparison: unwrapped(root.right) as ts.BinaryExpression, guard: root.left };
}

/** `i + k <= n` (or `k + i`, `i - k`) rewritten as `i <= n - k`, the counted form, when the condition is one such comparison
 * (optionally the left side of `&&`); undefined otherwise. */
function counterOffsetRewrite(condition: ts.Expression, counter: string): string | undefined {
  let root = condition;
  while (ts.isParenthesizedExpression(root)) root = root.expression;
  let rest = '';
  if (ts.isBinaryExpression(root) && root.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    rest = ` && ${root.right.getText()}`;
    root = root.left;
    while (ts.isParenthesizedExpression(root)) root = root.expression;
  }
  if (!ts.isBinaryExpression(root) || !COMPARATORS.has(root.operatorToken.kind)) return;
  const isCounter = (node: ts.Expression) => ts.isIdentifier(node) && node.text === counter;
  const mentions = (node: ts.Node): boolean => isCounter(node as ts.Expression) || !!ts.forEachChild(node, child => mentions(child) || undefined);
  const split = (side: ts.Expression): { sign: '+' | '-'; offset: string } | undefined => {
    while (ts.isParenthesizedExpression(side)) side = side.expression;
    if (!ts.isBinaryExpression(side)) return;
    const op = side.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken && isCounter(side.left) && !mentions(side.right)) return { sign: '+', offset: side.right.getText() };
    if (op === ts.SyntaxKind.PlusToken && isCounter(side.right) && !mentions(side.left)) return { sign: '+', offset: side.left.getText() };
    if (op === ts.SyntaxKind.MinusToken && isCounter(side.left) && !mentions(side.right)) return { sign: '-', offset: side.right.getText() };
    return;
  };
  const left = split(root.left), right = left ? undefined : split(root.right);
  const found = left ?? right, other = left ? root.right : root.left;
  if (!found || mentions(other)) return;
  const wrap = (text: string) => /^[\w$.]+$/.test(text) ? text : `(${text})`;
  const bound = `${wrap(other.getText())} ${found.sign === '+' ? '-' : '+'} ${wrap(found.offset)}`;
  const op = root.operatorToken.getText();
  return (left ? `${counter} ${op} ${bound}` : `${bound} ${op} ${counter}`) + rest;
}

/** Check whether a counter `for` loop has a canonical monotone finite form. */
function canonicalFor(node: ts.ForStatement): string | undefined {
  const initializer = node.initializer;
  if (!initializer || !ts.isVariableDeclarationList(initializer) || initializer.declarations.length !== 1 ||
      !(initializer.flags & ts.NodeFlags.Let))
    return 'declare exactly one `let` counter in the loop initializer';
  const declaration = initializer.declarations[0]!;
  if (!ts.isIdentifier(declaration.name) || !declaration.initializer) return 'initialize a single named counter';
  const counter = declaration.name.text;
  const condition = node.condition;
  const boundedCondition = finiteCounterComparison(condition, counter);
  if (!boundedCondition) {
    const moved = condition && counterOffsetRewrite(condition, counter);
    if (moved) return `keep the counter alone on one side of the comparison and move the arithmetic to the bound: write \`${moved}\``;
    return 'compare the counter with one bound using <, <=, > or >=, optionally joined by && to an early-exit condition such as `i < n && !found`';
  }
  const comparison = boundedCondition.comparison;
  const counterLeft = ts.isIdentifier(comparison.left) && comparison.left.text === counter;
  const bound = counterLeft ? comparison.right : comparison.left;
  const kind = comparison.operatorToken.kind;
  const upward = counterLeft ? kind === ts.SyntaxKind.LessThanToken || kind === ts.SyntaxKind.LessThanEqualsToken :
    kind === ts.SyntaxKind.GreaterThanToken || kind === ts.SyntaxKind.GreaterThanEqualsToken;
  const step = node.incrementor;
  let direction: 'up' | 'down' | undefined;
  if (step && (ts.isPostfixUnaryExpression(step) || ts.isPrefixUnaryExpression(step)) &&
      ts.isIdentifier(step.operand) && step.operand.text === counter)
    direction = step.operator === ts.SyntaxKind.PlusPlusToken ? 'up' : step.operator === ts.SyntaxKind.MinusMinusToken ? 'down' : undefined;
  else if (step && ts.isBinaryExpression(step) && ts.isIdentifier(step.left) && step.left.text === counter &&
      (step.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || step.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken) &&
      ((ts.isNumericLiteral(step.right) && Number(step.right.text.replaceAll('_', '')) > 0) ||
        (ts.isIdentifier(step.right) && step.right.text !== counter &&
          constNumericLiteralBefore(node, step.right.text) !== undefined)))
    direction = step.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken ? 'up' : 'down';
  if (!direction) return 'step the counter with ++, --, += n or -= n for a positive numeric literal or a same-scope const numeric literal';
  if ((direction === 'up') !== upward) return 'step the counter toward its bound';
  const assigned = assignedIdentifiers(node.statement);
  if (assigned.has(counter)) return 'do not assign the counter inside the loop body';
  const boundRoot = rootIdentifier(bound);
  if (boundedCondition.guard) {
    const guardAssignments = assignedIdentifiers(boundedCondition.guard);
    if (guardAssignments.has(counter)) return 'do not assign the counter in the early-exit condition';
    if (boundRoot && guardAssignments.has(boundRoot)) return 'do not reassign the loop bound in the early-exit condition';
  }
  if (boundRoot && assigned.has(boundRoot)) return 'do not reassign the loop bound inside the loop body';
  if (boundRoot && grownReceivers(node.statement).has(boundRoot))
    return 'do not grow the collection that bounds the loop inside its body';
  // A call in the bound (`n <= store.pages()`) is fine: the lowered loop evaluates its bound once, when it starts.
  return;
}

/** How a runtime `for ... of` refusal names the loop's source: its text (or the expression's), on one line and short. */
export function loopLabel(source: ts.Expression | string): string {
  const file = typeof source === 'string' ? undefined : parsedFile(source);
  const text = (typeof source === 'string' ? source : file ? source.getText(file) : 'value').replace(/\s+/g, ' ');
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

const parsedFile = (node: ts.Node): ts.SourceFile | undefined => {
  if (node.pos < 0) return undefined;
  let at: ts.Node | undefined = node;
  while (at && !ts.isSourceFile(at)) at = at.parent;
  return at;
};

/** Whether `expression` is a natural-language stopping predicate (an `nl` tagged template, modifier chain on one, or typed natlang callable). */
function isNlStoppingPredicate(expression: ts.Expression, checker?: ts.TypeChecker): boolean {
  let current: ts.Expression = expression;
  for (;;) {
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) ||
        ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current) || ts.isSatisfiesExpression(current))
      current = current.expression;
    if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression) &&
        ['with', 'in', 'on', 'partial', 'among'].includes(current.expression.name.text)) {
      current = current.expression.expression;
      continue;
    }
    break;
  }
  if (ts.isTaggedTemplateExpression(current)) {
    const tag = current.tag;
    if (ts.isIdentifier(tag) && tag.text === 'nl') return true;
    if (ts.isCallExpression(tag) && ts.isPropertyAccessExpression(tag.expression) &&
        ts.isIdentifier(tag.expression.expression) && tag.expression.expression.text === 'nl' && tag.expression.name.text === 'with')
      return true;
  }
  if (checker) {
    const type = checker.getTypeAtLocation(expression);
    if (type.getProperty('iterateOn') && type.getProperty('in') && type.getProperty('on')) return true;
  } else if (ts.isIdentifier(current)) {
    // Syntactic fallback (without a type checker): recognize `const done = nl\`...\`` declared in an enclosing block.
    const name = current.text;
    let scope: ts.Node | undefined = current.parent;
    while (scope) {
      if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
        for (const statement of scope.statements) {
          if (!ts.isVariableStatement(statement)) continue;
          for (const decl of statement.declarationList.declarations) {
            if (ts.isIdentifier(decl.name) && decl.name.text === name && decl.initializer && decl.getEnd() <= current.getStart())
              return isNlStoppingPredicate(decl.initializer);
          }
        }
      }
      scope = scope.parent;
    }
  }
  return false;
}

/** Whether `node` is an `iterateOn(...).until(tsPredicate)` chain with neither `.withMeasure(...)` nor `.withLimit(...)`. */
function isUnboundedUntil(node: ts.CallExpression, checker?: ts.TypeChecker): boolean {
  if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== 'until') return false;
  const predicate = node.arguments[0];
  if (!predicate || isNlStoppingPredicate(predicate, checker)) return false;
  let current: ts.Expression = node.expression.expression;
  let hasBound = false;
  let foundIterateOn = false;
  for (;;) {
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) ||
        ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current))
      current = current.expression;
    if (!ts.isCallExpression(current)) break;
    if (ts.isIdentifier(current.expression) && current.expression.text === 'iterateOn') {
      foundIterateOn = true;
      break;
    }
    if (ts.isPropertyAccessExpression(current.expression)) {
      const method = current.expression.name.text;
      if (method === 'iterateOn') { foundIterateOn = true; break; }
      if (method === 'withMeasure' || method === 'withLimit') hasBound = true;
      if (['onStep', 'checkProgress', 'withMeasure', 'withLimit', 'withSiteId'].includes(method)) {
        current = current.expression.expression;
        continue;
      }
    }
    break;
  }
  return foundIterateOn && !hasBound;
}

/** Diagnose forbidden loops and dynamic code in a constrained source file. */
export function checkConstrainedSource(file: ts.SourceFile, options: PolicyOptions = {}): NatlangDiagnostic[] {
  const diagnostics: NatlangDiagnostic[] = [];
  const displayPath = options.displayPath ?? (source => source.fileName);
  const report = (node: ts.Node, code: NatlangDiagnostic['code'], message: string) =>
    diagnostics.push({ ...spanOf(node, displayPath), code, message, severity: 'error' });
  const loopHint = ' Use `for (const item of array)` or `for (const [index, item] of array.entries())` (also `keys()` and `values()` of an array, Map or Set, and `string.matchAll(regex)`) for bounded collections, `for (const key in record)` for enumerable string keys, ' +
    'a counted `for (let i = 0; i < n; i++)` or stepped `for (let start = 0; start < total; start += 500)`, an array method, or `step.iterateOn(initial).until(done)` for open-ended iteration.';
  const visit = (node: ts.Node): void => {
    if (ts.isWhileStatement(node)) report(node, 'forbidden-loop', '`while` loops are not allowed here.' + loopHint);
    else if (ts.isDoStatement(node)) report(node, 'forbidden-loop', '`do ... while` loops are not allowed here.' + loopHint);
    else if (ts.isForStatement(node)) {
      const problem = canonicalFor(node);
      // A rewrite of this loop's own condition is the whole fix; the general list of loop forms would bury it.
      if (problem) report(node, 'forbidden-loop', `This \`for\` loop is not a checked finite counter loop: ${problem}.` +
        (problem.startsWith('keep the counter alone') ? '' : loopHint));
    } else if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) && node.asteriskToken)
      report(node, 'forbidden-loop', 'Generator functions are not allowed here.' + loopHint);
    else if (ts.isYieldExpression(node)) report(node, 'forbidden-loop', '`yield` is not allowed here.');
    else if (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'Function') &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
        !((ts.isVariableDeclaration(node.parent) || ts.isParameter(node.parent) || ts.isFunctionDeclaration(node.parent)) &&
          node.parent.name === node))
      report(node, 'forbidden-dynamic-code', `\`${node.text}\` is not allowed here.`);
    else if (ts.isIdentifier(node) && node.text === 'setInterval' && (!isNameOnly(node) ||
        (ts.isPropertyAccessExpression(node.parent) && ts.isIdentifier(node.parent.expression) && GLOBALS.has(node.parent.expression.text))))
      report(node, 'forbidden-loop', '`setInterval` is not available here; repeat with ' +
        '`iterateOn(step, initial).withLimit({ maxSteps })` and wait inside the step with `await new Promise(r => setTimeout(r, ms))`.');
    else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        ((node.expression.text === 'Symbol' && ITERATOR_SYMBOLS.has(node.name.text)) ||
          (node.expression.text === 'Iterator' && node.name.text === 'from')))
      report(node, 'forbidden-loop', ITERATOR_REFUSAL);
    else if (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ExtendsKeyword &&
        node.types.some(type => ts.isIdentifier(type.expression) && ['Iterator', 'AsyncIterator'].includes(type.expression.text)))
      report(node, 'forbidden-loop', ITERATOR_REFUSAL);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && !options.allowDynamicImport)
      report(node, 'forbidden-dynamic-code', 'Dynamic `import()` is not allowed here; use a static import.');
    else if (ts.isCallExpression(node) && isUnboundedUntil(node, options.checker))
      report(node, 'iteration-unbounded' as NatlangDiagnostic['code'],
        'An iteration with a TypeScript stopping predicate needs a bound: chain `.withMeasure(state => remaining)` or `.withLimit({ maxSteps })` before `.until(...)`, or use a natural-language predicate `until(nl`...`)`.');
    else if (ts.isForOfStatement(node) && options.checker) {
      const type = options.checker.getTypeAtLocation(node.expression);
      const collectionIteratorCall = (expression: ts.Expression): boolean => {
        while (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) ||
            ts.isNonNullExpression(expression)) expression = expression.expression;
        if (!ts.isCallExpression(expression) || !ts.isPropertyAccessExpression(expression.expression)) return false;
        const method = expression.expression.name.text;
        const receiver = options.checker!.getTypeAtLocation(expression.expression.expression);
        const every = (candidate: ts.Type, test: (item: ts.Type) => boolean): boolean =>
          candidate.isUnion() ? candidate.types.every(item => every(item, test)) : test(candidate);
        // entries/keys/values of an array, tuple, Map or Set, and matchAll of a string: finite views of a fixed collection.
        if (expression.arguments.length === 0 && ['entries', 'keys', 'values'].includes(method))
          return every(receiver, candidate => options.checker!.isArrayType(candidate) || options.checker!.isTupleType(candidate) ||
            ['Map', 'Set', 'ReadonlyMap', 'ReadonlySet'].includes(candidate.getSymbol()?.name ?? ''));
        if (method === 'matchAll' && expression.arguments.length === 1)
          return every(receiver, candidate => !!(candidate.flags & ts.TypeFlags.StringLike));
        return false;
      };
      const acceptable = (candidate: ts.Type): boolean => candidate.isUnion() ? candidate.types.every(acceptable) :
        !!(candidate.flags & (ts.TypeFlags.Any | ts.TypeFlags.StringLike)) || options.checker!.isArrayType(candidate) ||
        options.checker!.isTupleType(candidate) || ['Map', 'Set', 'ReadonlyMap', 'ReadonlySet'].includes(candidate.getSymbol()?.name ?? '');
      if (!acceptable(type) && !collectionIteratorCall(node.expression))
        report(node.expression, 'forbidden-loop', '`for ... of` here must iterate an array, string, Map or Set.' + loopHint);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return diagnostics;
}

export type AuthoredCallable = { id: string; name: string; node: ts.Node; file: ts.SourceFile };

/** Functions authored in a source file that receive entry guards and appear in the call graph. */
export function authoredCallables(file: ts.SourceFile, idPrefix: string): AuthoredCallable[] {
  const found: AuthoredCallable[] = [];
  const nameOf = (node: ts.Node): string => {
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) && node.name) return node.name.getText();
    if (ts.isConstructorDeclaration(node)) return 'constructor';
    const parent = node.parent;
    if (parent && (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
        parent.name) return parent.name.getText();
    return 'anonymous';
  };
  const visit = (node: ts.Node): void => {
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) ||
        ts.isConstructorDeclaration(node)) && node.body)
      found.push({ id: `${idPrefix}#${nameOf(node)}@${node.getStart()}`, name: nameOf(node), node, file });
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}
