import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAX_SHOWN_CHARS, SHOWN_CHARS, shownCharsFor } from '../dist/native/cutoff.js';
import { PageStore } from '../dist/native/pages.js';

test('the shown size of a tool output follows the context budget between floor and 10k default cap', () => {
  assert.equal(shownCharsFor(null), SHOWN_CHARS);
  assert.equal(shownCharsFor(undefined), SHOWN_CHARS);
  assert.equal(shownCharsFor(1024), SHOWN_CHARS);
  assert.equal(shownCharsFor(16384), 7168);
  assert.equal(shownCharsFor(65536), DEFAULT_MAX_SHOWN_CHARS);
  assert.equal(shownCharsFor(131072), DEFAULT_MAX_SHOWN_CHARS);
  assert.equal(shownCharsFor(65536, { maxChars: Infinity }), 28672);
  assert.ok(shownCharsFor(131072, { maxChars: Infinity }) > shownCharsFor(65536, { maxChars: Infinity }));
});

test('a text that fits the budget is shown whole; a longer one is paged at the budget', () => {
  const store = new PageStore();
  store.budget = shownCharsFor(65536);
  const evidence = 'x'.repeat(8000);
  assert.equal(store.show(evidence, 'item.evidence'), evidence);
  const long = Array.from({ length: 1000 }, (_, i) => `line ${i} ${'y'.repeat(40)}`).join('\n');
  const shown = store.show(long, 'item.evidence');
  assert.match(shown, /<<cut off: \d+ of \d+ characters not shown; only this display is shortened, item\.evidence holds the complete value; read_page\("amber", 2\) shows the next part>>/);
  assert.ok(shown.length > 7000 && shown.length < store.budget + 300);
  const page2 = store.read('amber', 2);
  assert.ok(page2.length > 7000);
  const small = new PageStore();
  assert.equal(small.budget, SHOWN_CHARS);
});
