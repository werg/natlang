import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';

const ts = createRequire(new URL('../ts-host/package.json', import.meta.url))('typescript');
const root = resolve(process.argv[2] ?? '');
if (!root || !existsSync(root)) throw new Error('usage: check-staged-package.mjs DIRECTORY');
function files(path) {
  return readdirSync(path).flatMap(name => {
    const child = join(path, name); return statSync(child).isDirectory() ? files(child) : [child];
  });
}
function relativeSpecifiers(text, fileName) {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false);
  const out = [];
  const visit = node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.moduleSpecifier.text.startsWith('.')) out.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      if (node.arguments[0].text.startsWith('.')) out.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      if (node.argument.literal.text.startsWith('.')) out.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
const missing = [];
for (const file of files(root).filter(path => ['.js', '.ts'].includes(extname(path)))) {
  for (const specifier of relativeSpecifiers(readFileSync(file, 'utf8'), file)) {
    const target = resolve(dirname(file), specifier);
    const declaration = target.endsWith('.js') ? target.slice(0, -3) + '.d.ts' : '';
    if (!existsSync(target) && (!declaration || !existsSync(declaration))) missing.push(`${file}: ${specifier}`);
  }
}
if (missing.length) throw new Error(`broken relative package imports:\n${missing.join('\n')}`);
process.stdout.write(`checked ${root}\n`);
