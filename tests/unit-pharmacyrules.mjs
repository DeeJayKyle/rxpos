// The pure pharmacy rules moved out of the big screens (src/pharmacyrules.ts from store.tsx, src/purchaselines.ts
// from pages/Purchases.tsx): prices, stock alerts, phone numbers, templates and Add Stock's invoice lines
import assert from 'node:assert/strict';
import { markupPrice, isLowStock, expiryBatches, expiryCounts, supplierPrices, normalizePhone, fillTemplate } from '../src/pharmacyrules.ts';
import * as viaStore from '../src/pharmacyrules.ts';
import { unitForForm, numOrBlank, unitCost, baseCost, lineTotal, editLine } from '../src/purchaselines.ts';
import fs from 'node:fs';
let passed = 0;
const ok = (n, fn) => { fn(); passed++; console.log('PASS ', n); };
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

ok('markup price: cost × (1 + markup%), rounded, or up to the price step', () => {
  assert.equal(markupPrice(1000, 50), 1500); assert.equal(markupPrice(333, 10), 366); assert.equal(markupPrice(333, 10, 50), 400);
  assert.equal(markupPrice('', 50), 0); assert.equal(markupPrice(-5, 50), 0);
});
ok('low stock only counts medicines in stock at or below their reorder level', () => {
  assert.equal(isLowStock({ id: 'a', stock: 5, reorder: 5 }), true); assert.equal(isLowStock({ id: 'a', stock: 0, reorder: 5 }), false);
  assert.equal(isLowStock({ id: 'a', stock: 6, reorder: 5 }), false); assert.equal(isLowStock({ id: 'a', stock: 1, reorder: 0 }), false);
});
ok('expiry: expired and soon batches with stock left, earliest first; counts per medicine', () => {
  const products = [{ id: 'a', stock: 10 }, { id: 'b', stock: 0 }];
  const batches = { a: [{ id: '1', qty: 5, expiry: day(20) }, { id: '2', qty: 5, expiry: day(-1) }, { id: '3', qty: 0, expiry: day(-9) }, { id: '4', qty: 5, expiry: day(5) }], b: [{ id: '5', qty: 3, expiry: day(-3) }] };
  const r = expiryBatches(products, (id) => batches[id], 30);
  assert.deepEqual(r.soon.map((b) => b.id), ['4', '1']); assert.deepEqual(r.expired.map((b) => b.id), ['2']);
  const c = expiryCounts(products, (id) => batches[id], 10);
  assert.equal(c.soon, 1); assert.equal(c.expired, 1); assert.equal(c.soonBatches.length, 1);
});
ok('supplier prices: each supplier\'s latest cost per medicine, cheapest first', () => {
  const m = supplierPrices([
    { id: 'p1', supplierId: 's1', supplierName: 'One', date: '2026-01-01', items: [{ productId: 'a', cost: 100 }] },
    { id: 'p2', supplierId: 's1', supplierName: 'One', date: '2026-02-01', items: [{ productId: 'a', cost: 120 }] },
    { id: 'p3', supplierId: 's2', supplierName: 'Two', date: '2026-01-15', items: [{ productId: 'a', cost: 110 }, { productId: 'b', cost: 0 }] },
    { id: 'p4', date: '2026-03-01', items: [{ productId: 'a', cost: 1 }] },
  ]);
  assert.deepEqual(m.get('a').map((x) => [x.supplierId, x.cost]), [['s2', 110], ['s1', 120]]); assert.equal(m.has('b'), false);
});
ok('phone numbers become 256…', () => {
  for (const [i, o] of [['0772 123 456', '256772123456'], ['+256772123456', '256772123456'], ['00256772123456', '256772123456'], ['772123456', '256772123456']]) assert.equal(normalizePhone(i), o);
  assert.equal(normalizePhone('0712345678', '254'), '254712345678');
});
ok('templates fill known {placeholders} and leave the rest', () => assert.equal(fillTemplate('Hi {name}, {x} owes {n}', { name: 'Ann', n: 0 }), 'Hi Ann, {x} owes 0'));
ok('store.tsx still re-exports every moved rule', () => {
  const store = fs.readFileSync(new URL('../src/store.tsx', import.meta.url), 'utf8');
  const line = store.match(/export \{([^}]*)\} from '\.\/pharmacyrules\.ts'/);
  assert.ok(line); const names = line[1].split(',').map((s) => s.trim()).sort();
  assert.deepEqual(names, Object.keys(viaStore).filter((k) => typeof viaStore[k] === 'function').sort());
});

ok('a new medicine is sold by its formulation\'s unit', () => { assert.equal(unitForForm('Syrups'), 'Bottle'); assert.equal(unitForForm('Devices'), 'Unit'); });
ok('numbers to 2 places or blank', () => { assert.equal(numOrBlank(1 / 3), '0.33'); assert.equal(numOrBlank(''), ''); assert.equal(numOrBlank('x'), ''); assert.equal(numOrBlank(null), ''); });
ok('a line typed as a total keeps total ÷ qty unrounded; by the box divides by the box size', () => {
  const l = { by: 'total', total: '1000', qty: '3', cost: '333.33', recvSize: '10' };
  assert.equal(unitCost(l) * 3, 1000); assert.equal(lineTotal(l), 1000); assert.equal(baseCost(l), 1000 / 3 / 10);
  assert.equal(lineTotal({ by: 'unit', qty: '4', cost: '250' }), 1000); assert.equal(unitCost({ cost: '' }), 0);
});
ok('editing a line: total works out the cost; cost works out the total; qty keeps whichever was typed', () => {
  let l = editLine({ qty: '2', cost: '', total: '' }, { total: '500' });
  assert.equal(l.by, 'total'); assert.equal(l.cost, '250');
  l = editLine(l, { qty: '4' }); assert.equal(l.cost, '125'); assert.equal(l.total, '500');
  l = editLine(l, { cost: '100' }); assert.equal(l.by, 'unit'); assert.equal(l.total, '400');
  l = editLine(l, { qty: '5' }); assert.equal(l.total, '500'); assert.equal(l.derived, false);
  assert.equal(editLine({ qty: '0', by: 'total', total: '9' }, { total: '9' }).cost, '');
});
ok('clearing the price goes back to today\'s price only for a medicine already priced', () => {
  assert.equal(editLine({ basePrice: 1200, price: '1500' }, { price: '' }).price, '1200');
  assert.equal(editLine({ basePrice: 0, price: '1500' }, { price: '' }).price, '');
});
console.log(`\n${passed} passed, 0 failed`);
