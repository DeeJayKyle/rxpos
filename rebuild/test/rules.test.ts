// The rebuild uses today's business rules unchanged (src/rules/README.md): each file must be byte-identical to the live one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

test('every rule module is an exact copy of the live app\'s', () => {
  const dir = new URL('../src/rules/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 22);
  for (const f of files) assert.equal(readFileSync(new URL(f, dir), 'utf8'), readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8'), `${f} differs from src/${f}`);
});

test('the copies load and work in the rebuild', async () => {
  const { searchProducts } = await import('../src/rules/search.js');
  const { parseGs1 } = await import('../src/rules/gs1.js');
  const { maxDiscountOf } = await import('../src/rules/access.js');
  assert.equal(typeof searchProducts, 'function');
  assert.equal(typeof parseGs1, 'function');
  assert.equal(typeof maxDiscountOf, 'function');
});
