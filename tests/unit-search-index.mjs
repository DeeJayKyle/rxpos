// The till's search index (src/searchindex.ts, run in src/workers/search-worker.ts): the same answers in the same
// order as src/search.ts, fast enough for every key; and which rows of a long table are drawn (src/virtualwindow.ts).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { searchProducts, searchKey, fold } from '../src/search.ts';
import { buildIndex, queryIndex, rankIds } from '../src/searchindex.ts';
import { windowSegments, OVERSCAN } from '../src/virtualwindow.ts';

const BRANDS = ['Amoxyl', 'Panadol', 'Coartem', 'Cipro', 'Brufen', 'Flagyl', 'Zentel', 'Ventolin', 'Augmentin', 'Septrin', 'Paediatric Zinc', 'Ferrous Sulphate', 'Oméga', 'Hydrocort', 'Lonart'];
const GENERICS = ['Amoxicillin', 'Paracetamol', 'Artemether/Lumefantrine', 'Ciprofloxacin', 'Ibuprofen', 'Metronidazole', 'Albendazole', 'Salbutamol', 'Co-amoxiclav', 'Co-trimoxazole', 'Zinc', 'Iron', 'Omeprazole', 'Hydrocortisone'];
const FORMS = ['Tablets', 'Capsules', 'Syrup', 'Cream', 'Injection'];
// 12,000 medicines: more than the built-in list (9,700) and a pharmacy's own together; every 7th out of stock
const list = Array.from({ length: 12000 }, (_, i) => ({ id: 'm' + i, name: `${BRANDS[i % BRANDS.length]} ${i % 400} ${(i * 37) % 1000}mg`, generic: GENERICS[(i * 5) % GENERICS.length], form: FORMS[i % 5], category: 'C' + (i % 14), barcode: String(6001000000000 + i * 7919), stock: i % 7 ? i % 50 : 0, ...(i % 900 === 0 ? { aliases: ['Oldname ' + i] } : {}) }));
const entries = list.map((p) => [p.id, p.name, searchKey(p)]);
const index = buildIndex(entries);
const byId = new Map(list.map((p) => [p.id, p]));

test('the index gives exactly the till\'s own search, in the same order', () => {
  const queries = ['a', 'am', 'amo', 'amox', 'amoxy', 'amoxycillin', 'panadol 12', 'tabs', 'tablets cipro', 'co-amox', '500mg', '500 mg', 'paediatric', 'sulphate', 'omega', 'oldname 900', '6001', '600100', list[77].barcode, 'zzz', 'c1', 'ibu cream', '%', 'mol par', '  brufen  ', 'lum art tablets', '1'];
  for (const q of queries) assert.deepEqual(rankIds(queryIndex(index, q), byId).map((p) => p.id), searchProducts(list, q).map((p) => p.id), q);
});

test('the page\'s filters, the limit and stock changes are applied to the answer, not the index', () => {
  const ranks = queryIndex(index, 'amox');
  const only = rankIds(ranks, byId, (p) => p.category === 'C3', 80);
  assert.deepEqual(only.map((p) => p.id), searchProducts(list.filter((p) => p.category === 'C3'), 'amox').slice(0, 80).map((p) => p.id));
  const sold = new Map([...byId].map(([k, p]) => [k, { ...p, stock: 0 }]));
  assert.ok(rankIds(ranks, sold, undefined, 5).every((p) => p.stock === 0)); // the new stock figures, same index
  assert.deepEqual(rankIds(ranks, new Map()), []); // a deleted medicine is left out
});

test('a search takes under 5 ms with 12,000 medicines', () => {
  const qs = ['am', 'amox', 'amoxicillin', 'panadol 12', '500mg', 'cip tab', '600100', 'zentel'];
  for (const q of qs) { fold(q); queryIndex(index, q); }
  const took = [];
  for (let r = 0; r < 25; r++) for (const q of qs) { const t = performance.now(); queryIndex(index, q); took.push(performance.now() - t); }
  took.sort((a, b) => a - b);
  const median = took[took.length >> 1];
  console.log(`    median ${median.toFixed(2)} ms, 95% under ${took[Math.floor(took.length * 0.95)].toFixed(2)} ms`);
  assert.ok(median < 5, `median ${median} ms`);
});

test('the worker file only wraps the index', () => assert.match(fs.readFileSync(new URL('../src/workers/search-worker.ts', import.meta.url), 'utf8'), /buildIndex[\s\S]*queryIndex/));

const drawn = (segs) => segs.filter((s) => s.rows).reduce((a, s) => a + s.rows[1] - s.rows[0], 0);
const height = (segs, h) => segs.reduce((a, s) => a + (s.space ?? Array.from({ length: s.rows[1] - s.rows[0] }, (_, k) => h(s.rows[0] + k)).reduce((x, y) => x + y, 0)), 0);
test('a long table draws only the rows on the screen, and keeps its full height', () => {
  for (const top of [-300, 0, 5000, 27000, 1e9]) {
    const segs = windowSegments(1000, new Map(), 40, top, 800);
    assert.ok(drawn(segs) <= 20 + 2 * OVERSCAN + 2, `${drawn(segs)} rows at ${top}`);
    assert.equal(height(segs, () => 40), 40000);
  }
  const mid = windowSegments(1000, new Map(), 40, 4000, 800).find((s) => s.rows).rows; // rows 100–119 are in view
  assert.ok(mid[0] <= 100 && mid[1] >= 120 && mid[0] % 2 === 0);
});
test('…the row with the cursor stays, wherever the list is scrolled, and measured heights count', () => {
  const segs = windowSegments(500, new Map([[0, 200]]), 50, 10000, 600, [3, -1, 9999]);
  assert.deepEqual(segs.filter((s) => s.rows)[0].rows, [3, 4]);
  assert.equal(height(segs, (i) => (i ? 50 : 200)), 200 + 499 * 50);
});
after(() => console.log(process.exitCode ? '0 passed, 1 failed' : '6 passed, 0 failed'));
