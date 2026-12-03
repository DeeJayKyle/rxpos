// tools/delivery-repack.mjs: lines received as single units at a box's price become boxes (fictional data, the shape of
// a real delivery on 3 Dec 2026). Pure plan only: nothing is written.
import assert from 'node:assert/strict';
import { planRepack } from '../tools/delivery-repack.mjs';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const live = {
  products: [{ id: 'los', name: 'Losartan-H 30s', cost: 11500, price: 600 }, { id: 'asp', name: 'Aspirin-75', cost: 1000, price: 200, packs: [{ name: 'Strip', size: 10 }] }, { id: 'syr', name: 'Syrup', cost: 3000, price: 5000 }],
  batches: [{ id: 'b0', productId: 'los', cost: 360 }, { id: 'b1', productId: 'los', cost: 11500 }, { id: 'b2', productId: 'asp', cost: 1000 }, { id: 'b3', productId: 'syr', cost: 3000 }],
  purchases: [{ id: 'g13', number: 'GRN-13', date: '2026-12-03', updatedAt: '2026-12-03T11:11:06Z', branchId: 'main', total: 110500, items: [
    { productId: 'los', name: 'Losartan-H 30s', qty: 5, cost: 11500, batchId: 'b1' },
    { productId: 'asp', name: 'Aspirin-75', qty: 50, cost: 1000, batchId: 'b2', pack: { name: 'Strip', size: 10, count: 5, cost: 10000 } },
    { productId: 'syr', name: 'Syrup', qty: 1, cost: 3000, batchId: 'b3' }] }],
  sales: [{ id: 's0', number: 'R-0', date: '2026-12-02T10:00:00Z', items: [{ id: 'los', qty: 1, cost: 400 }] },
    { id: 's1', number: 'R-1', date: '2026-12-03T15:00:00Z', items: [{ id: 'los', qty: 30, cost: 11500, alloc: [{ batchId: 'b0', qty: 30 }] }, { id: 'syr', qty: 1, cost: 3000 }] },
    { id: 's2', number: 'R-2', date: '2026-12-03T16:00:00Z', items: [{ id: 'los', qty: 10, cost: 11500, alloc: [{ batchId: 'b0', qty: 4 }, { batchId: 'b1', qty: 6 }] }] }],
};
const plan = planRepack(live, 'GRN-13', new Map([['losartan-h 30s', 30], ['aspirin-75', 100]]), { now: '2026-12-03T19:00:00Z', id: () => 'x' });
ok('each named line becomes boxes; the line total stays', () => {
  const pu = plan.records.find((r) => r.t === 'purchases').rec;
  assert.deepEqual(pu.items.map((i) => [i.qty, i.cost, i.pack?.count, i.pack?.size]), [[150, 383.3333, 5, 30], [500, 100, 5, 100], [1, 3000, undefined, undefined]]);
  assert.equal(pu.items.reduce((a, i) => a + i.qty * i.cost, 0).toFixed(0), '110500');
  assert.equal(pu.total, 110500); assert.equal(pu.updatedAt, undefined);
});
ok('the missing units go into the same batch, and batch and medicine get the cost a unit and a Box', () => {
  assert.deepEqual(plan.records.filter((r) => r.t === 'movements').map((r) => [r.rec.productId, r.rec.batchId, r.rec.qty, r.rec.type]), [['los', 'b1', 145, 'Purchase edit'], ['asp', 'b2', 450, 'Purchase edit']]);
  assert.deepEqual(plan.records.filter((r) => r.t === 'batches').map((r) => [r.id, r.rec.cost]), [['b1', 383.3333], ['b2', 100]]);
  const meds = plan.records.filter((r) => r.t === 'products').map((r) => r.rec);
  assert.deepEqual(meds.map((p) => [p.id, p.cost, p.packs.map((k) => k.name + k.size).join()]), [['los', 383.3333, 'Box30'], ['asp', 100, 'Strip10,Box100']]);
});
ok('sale lines since the delivery with the wrong cost get the cost of the batches they were sold from', () => {
  assert.deepEqual(plan.salesFixed, ['R-1', 'R-2']);
  const sales = plan.records.filter((r) => r.t === 'sales').map((r) => r.rec.items.map((i) => i.cost));
  assert.deepEqual(sales, [[360, 3000], [374]]);
  assert.equal(plan.records.some((r) => r.t === 'batches' && r.id === 'b0'), false, 'the older batch keeps its own cost');
});
console.log(`\n${passed} passed, 0 failed`);
