import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relativeImportSpecifiers } from '../scripts/source-imports.mjs';

test('layering sees static, type-only, lazy and CommonJS dependencies', () => {
  const source = [
    `import './side-effect.js';`,
    `import type { Schema } from './schema.js';`,
    `export { thing } from '../thing.js';`,
    `export type { Result } from './result.js';`,
    `type Input = import('./input.js').Input;`,
    `import legacy = require('./legacy.js');`,
    `const lazy = import('./lazy.js', { with: { type: 'json' } });`,
    'const templated = import(`./templated.js`);',
    `const required = require('./required.js');`,
    `import external from 'external';`,
  ].join('\n');
  assert.deepEqual(relativeImportSpecifiers(source).sort(), [
    '../thing.js', './input.js', './lazy.js', './legacy.js', './required.js', './result.js',
    './schema.js', './side-effect.js', './templated.js',
  ].sort());
});

test('generated source strings and comments do not create layering edges', () => {
  const generated = `import { fake } from '../fake.js';\nconst load = import('./also-fake.js');`;
  const source = [
    `export const GENERATED_SOURCE = ${JSON.stringify(generated)};`,
    `// import '../comment.js';`,
    `/* export * from './block-comment.js'; */`,
    'const prose = `import "./template-prose.js";`;',
    `import { actual } from './actual.js';`,
  ].join('\n');
  assert.deepEqual(relativeImportSpecifiers(source), ['./actual.js']);
});

test('an actual import inside a template interpolation remains a dependency', () => {
  const source = 'const text = `source text ${await import("./actual.js")}`;';
  assert.deepEqual(relativeImportSpecifiers(source), ['./actual.js']);
});
