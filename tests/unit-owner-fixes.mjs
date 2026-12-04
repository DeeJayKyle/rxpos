// tools/owner-fixes.mjs: plans for the owner's fixes (fictional data). Pure plans only: nothing is written.
import assert from 'node:assert/strict';
import { planRedate, planExpired, planReprice } from '../tools/owner-fixes.mjs';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const live = {
  products: [{ id: 'a', name: 'Amoxil 500', cost: 100, price: 300 }, { id: 'b', name: 'Brain Tonic', unit: 'Pack of 30', cost: 36000, price: 1500 }, { id: 'c', name: 'Stetho', cost: 37000, price: 10000 }, { id: 'd', name: 'Amlo 10mg 28s', cost: 550, price: 500 }, { id: 'e', name: 'Denk', unit: 'Pack of 30', cost: 36390, price: 1200 }],
  batches: [{ id: 'b1', productId: 'a', batch: 'X1', expiry: '2026-11-30', cost: 90 }, { id: 'b2', productId: 'a', batch: 'X2', expiry: '2027-05-01', cost: 100 }, { id: 'b3', productId: 'a', batch: 'X3', expiry: '2026-10-01', cost: 80 }],
  movements: [{ productId: 'a', batchId: 'b1', qty: 20, branchId: 'main' }, { productId: 'a', batchId: 'b1', qty: -5, branchId: 'main' }, { productId: 'a', batchId: 'b2', qty: 10 }, { productId: 'a', batchId: 'b3', qty: 4 }, { productId: 'a', batchId: 'b3', qty: -4 }],
  purchases: [{ id: 'p1', number: 'GRN-1', date: '2026-11-30', total: 960000, items: [] }],
};
ok('redate moves only the delivery date', () => {
  const r = planRedate(live, 'GRN-1', '2026-12-01');
  assert.equal(r.records.length, 1); assert.equal(r.records[0].rec.date, '2026-12-01'); assert.equal(r.records[0].rec.total, 960000);
  assert.equal(planRedate(live, 'GRN-1', '2026-11-30').records.length, 0);
  assert.throws(() => planRedate(live, 'GRN-9', '2026-12-01'));
});
ok('expired writes off only expired lots with stock left, at their batch cost', () => {
  const r = planExpired(live, '2026-12-04', { now: 'T', id: () => '1' });
  assert.equal(r.records.length, 1);
  assert.deepEqual([r.records[0].rec.qty, r.records[0].rec.batchId, r.records[0].rec.type], [-15, 'b1', 'Expired write-off']);
  assert.equal(r.value, 1350);
});
ok('reprice: a pack cost becomes a unit cost, otherwise the price takes the markup', () => {
  const r = planReprice(live, { markup: 50 });
  assert.equal(r.records.length, 4);
  assert.equal(r.records.find((x) => x.id === 'd').rec.price, 825); // 550 ÷ 28 is far below the price: not a pack's cost
  assert.deepEqual([r.records.find((x) => x.id === 'e').rec.cost, r.records.find((x) => x.id === 'e').rec.price], [1213, 1820]);
  assert.equal(r.records.find((x) => x.id === 'b').rec.cost, 1200);
  assert.equal(r.records.find((x) => x.id === 'c').rec.price, 55500);
});
console.log(`\n${passed} passed, 0 failed`);
