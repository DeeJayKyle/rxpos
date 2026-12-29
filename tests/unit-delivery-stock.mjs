// A delivery whose stock never went in (src/deliverystock.ts), fictional pharmacy: the lines with no Purchase stock
// line are found, a line edited down or two lines of one medicine are judged on their total, other deliveries' and
// other branches' stock lines don't count, imported deliveries are skipped, and the stock is dated on the delivery's day.
import assert from 'node:assert/strict';
import { missingStock, missingValue, restoreTime, deliveryRefs, deliveriesMissing, raisedSince, restoreId } from '../src/deliverystock.ts';
import { deliveriesWithoutStock } from '../worker/summary.ts';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };

const grn = { id: 'g1', number: 'GRN-T-1', invoice: '', branchId: 'main', date: '2026-12-11', items: [
  { productId: 'p1', name: 'Sample Tabs', qty: 100, cost: 110, batch: 'A1', expiry: '2029-04-30' },
  { productId: 'p2', name: 'Sample Gel', qty: 5, cost: 2600, batch: 'G1', expiry: '2029-03-30' },
] };
const mv = (productId, qty, type, ref, branchId = 'main') => ({ productId, qty, type, ref, branchId });

ok('a delivery with none of its stock lines: every line is missing, at its costs', () => {
  const m = missingStock(grn, [mv('p1', -4, 'Sale', 'R1')]);
  assert.deepEqual(m.map((l) => [l.productId, l.qty, l.cost, l.batch, l.expiry, l.n]), [['p1', 100, 110, 'A1', '2029-04-30', 0], ['p2', 5, 2600, 'G1', '2029-03-30', 1]]);
  assert.equal(missingValue(m), 24000);
});
ok('a received delivery has nothing missing (the ref is the invoice, or the GRN without one)', () => {
  assert.deepEqual(missingStock(grn, [mv('p1', 100, 'Purchase', 'GRN-T-1'), mv('p2', 5, 'Purchase', 'GRN-T-1')]), []);
  const inv = { ...grn, invoice: '4863' };
  assert.deepEqual(missingStock(inv, [mv('p1', 100, 'Purchase', '4863'), mv('p2', 5, 'Purchase', 'GRN-T-1')]), []);
  assert.deepEqual([...deliveryRefs(inv)], ['4863', 'GRN-T-1']);
});
ok('an edit counts: a line edited down (and its record saying so) is whole', () => {
  const edited = { ...grn, items: [{ ...grn.items[0], qty: 80 }, grn.items[1]] };
  assert.deepEqual(missingStock(edited, [mv('p1', 100, 'Purchase', 'GRN-T-1'), mv('p1', -20, 'Purchase edit', 'GRN-T-1'), mv('p2', 5, 'Purchase', 'GRN-T-1')]), []);
});
ok('only part of a line in: the rest is missing; two lines of one medicine share what is in', () => {
  assert.deepEqual(missingStock(grn, [mv('p1', 60, 'Purchase', 'GRN-T-1'), mv('p2', 5, 'Purchase', 'GRN-T-1')]).map((l) => [l.productId, l.qty]), [['p1', 40]]);
  const two = { ...grn, items: [grn.items[0], { ...grn.items[0], batch: 'A2', qty: 50 }] };
  assert.deepEqual(missingStock(two, [mv('p1', 120, 'Purchase', 'GRN-T-1')]).map((l) => [l.batch, l.qty]), [['A2', 30]]);
});
ok("another delivery's or another branch's stock lines don't count", () => {
  assert.equal(missingStock(grn, [mv('p1', 100, 'Purchase', 'GRN-T-2'), mv('p2', 5, 'Purchase', 'GRN-T-1', 'b2')]).length, 2);
});
ok('imported deliveries and empty lines are skipped', () => {
  assert.deepEqual(missingStock({ ...grn, imported: true }, []), []);
  assert.deepEqual(missingStock({ ...grn, items: [{ productId: 'p1', qty: 0 }, { name: 'no medicine', qty: 3 }] }, []), []);
});
ok("a corrected invoice number doesn't make the stock look missing (its lines keep the old number, in the delivery's own batches)", () => {
  const p = { ...grn, invoice: 'NEW-9', items: grn.items.map((i, k) => ({ ...i, batchId: 'b' + k })) };
  const m = [{ ...mv('p1', 100, 'Purchase', 'OLD-9'), batchId: 'b0' }, { ...mv('p2', 5, 'Purchase', 'OLD-9'), batchId: 'b1' }];
  assert.deepEqual(missingStock(p, m), []);
  assert.equal(missingStock(p, [{ ...m[0], batchId: 'other' }, m[1]]).length, 1);
});
ok('a device with recent history never judges an older unpaid delivery: its stock lines are not on the device', () => {
  const old = { ...grn, id: 'g0', date: '2026-09-02' };
  assert.deepEqual([...deliveriesMissing([old, grn], [], '2026-11-01').keys()], ['g1']);
  assert.deepEqual([...deliveriesMissing([old, grn], [], '').keys()], ['g0', 'g1']);
});
ok('a delivery a person marked as right is not flagged again', () => assert.deepEqual(missingStock({ ...grn, stockChecked: { by: 'Ada' } }, []), []));
ok('medicines counted or added by hand since the delivery are pointed out', () => {
  const l = missingStock(grn, []), hand = (type, qty, date, b = 'main') => ({ productId: 'p1', type, qty, date, branchId: b });
  assert.deepEqual(raisedSince(grn, l, [hand('Stock count', 100, '2026-12-13T08:00:00Z')]).map((x) => x.name), ['Sample Tabs']);
  assert.deepEqual(raisedSince(grn, l, [hand('Stock count', 100, '2026-12-01T08:00:00Z'), hand('Stock count', -3, '2026-12-13T08:00:00Z'), hand('Stock count', 9, '2026-12-13T08:00:00Z', 'b2'), hand('Sale', 1, '2026-12-13')]), []);
});
ok('a restored line has the same id on every device', () => { const [l] = missingStock(grn, []); assert.equal(restoreId(grn, l), restoreId({ ...grn }, { ...l })); });
ok("the stock is dated on the delivery's day: noon in Uganda for an earlier day, now for today's", () => {
  assert.equal(restoreTime('2026-12-11', '2026-12-12T15:00:00.000Z', '2026-12-12'), '2026-12-11T09:00:00.000Z');
  assert.equal(restoreTime('2026-12-12', '2026-12-12T15:00:00.000Z', '2026-12-12'), '2026-12-12T15:00:00.000Z');
  assert.equal(restoreTime('', '2026-12-12T15:00:00.000Z', '2026-12-12'), '2026-12-12T15:00:00.000Z');
});
// the evening summary's list (worker/summary.ts), read from a stand-in for the cloud database
const fakeDb = (purchases, movements) => ({ prepare: (sql) => ({ bind: () => ({ all: async () => ({ results: (sql.includes("t = 'purchases'") ? purchases : sql.includes("t = 'movements'") ? movements : []).map((r) => ({ rec: JSON.stringify(r) })) }) }) }) });
const later = { ...grn, id: 'g2', number: 'GRN-T-2', date: '2026-12-12', items: [grn.items[0]] };
const list = await deliveriesWithoutStock(fakeDb([grn, later], [mv('p1', 100, 'Purchase', 'GRN-T-2')]), 't1', '2026-12-12');
ok('the evening summary lists only the delivery whose stock is not in, with its value', () => {
  assert.deepEqual(list, [{ number: 'GRN-T-1', supplier: '—', date: '2026-12-11', lines: 2, value: 24000 }]);
});
console.log(`\n${passed} passed, 0 failed`);
