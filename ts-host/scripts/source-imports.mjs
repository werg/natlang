import ts from 'typescript';

/** Relative source dependencies, including type-only and lazy imports; strings containing source are data. */
export function relativeImportSpecifiers(text, fileName = 'source.ts') {
  const imports = new Set();
  const add = node => {
    if (node && ts.isStringLiteralLike(node) && /^(?:\.{1,2}\/|\.{1,2}$)/.test(node.text)) imports.add(node.text);
  };
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
      add(node.moduleReference.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        ts.isIdentifier(node.expression) && node.expression.text === 'require')) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false));
  return [...imports];
}
