// Batches at the till: first-expiry split of one line (18 + 12), the short-expiry offer (src/clearance.ts), and putting
// right a batch sold below zero (src/reassign.ts).
import assert from 'node:assert/strict';
import { basketSplit, clearanceFor, clearancePrice, clearanceRule } from '../src/clearance.ts';
import { reassignPlan, reassignTargets, balancedReassigns, REASSIGN } from '../src/reassign.ts';
import { shrinkage } from '../src/stockcontrol.ts';

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS  ' + name); };
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const A = { id: 'a', batch: 'A1', expiry: inDays(20), qty: 18 }, B = { id: 'b', batch: 'B1', expiry: inDays(400), qty: 60 };

ok('30 packs take 18 from the batch that expires first and 12 from the next: one line, two takes', () => {
  const s = basketSplit([{ id: 'p', qty: 30 }], () => [A, B]);
  assert.deepEqual(s.get('p').map((t) => [t.batchId, t.qty]), [['a', 18], ['b', 12]]);
});
ok('two lines of one medicine do not take the same packs', () => {
  const s = basketSplit([{ id: 'p', qty: 10 }, { id: 'p2', qty: 10 }], () => [A, B]);
  assert.deepEqual(s.get('p2').map((t) => [t.batchId, t.qty]), [['a', 8], ['b', 2]]);
});
ok('an expired batch is never taken', () => {
  assert.deepEqual(basketSplit([{ id: 'p', qty: 5 }], () => [{ ...A, expiry: inDays(-1) }, B]).get('p').map((t) => t.batchId), ['b']);
});
ok('the clearance rule: off by default, and a rule that makes no sense is off', () => {
  assert.equal(clearanceRule({}), null);
  assert.equal(clearanceRule({ clearance: { on: true, days: 0 } }), null);
  assert.equal(clearanceRule({ clearance: { on: true, pct: 100 } }), null);
  assert.deepEqual(clearanceRule({ clearance: { on: true } }), { days: 45, pct: 15, cashiers: false });
});
ok('within 45 days: 15% is suggested; only when the whole line is short-dated; never for expired stock', () => {
  const rule = clearanceRule({ clearance: { on: true } });
  const takes = (q) => basketSplit([{ id: 'p', qty: q }], () => [A, B]).get('p');
  assert.deepEqual([clearanceFor(rule, takes(10)).all, clearanceFor(rule, takes(10)).pct], [true, 15]);
  assert.equal(clearanceFor(rule, takes(30)).all, false);
  assert.equal(clearanceFor(rule, [{ qty: 1, expiry: B.expiry }]), null);
  assert.equal(clearanceFor(rule, [{ qty: 1, expiry: inDays(-3) }]), null);
  assert.equal(clearanceFor(null, takes(10)), null);
});
ok('the offer is never below cost and never raises a price', () => {
  assert.equal(clearancePrice(1000, 500, 15), 850);
  assert.equal(clearancePrice(1000, 900, 15), 900);
  assert.equal(clearancePrice(1000, 1200, 15), 1000);
});
ok('a batch 3 below zero: two opposite movements put it right and the total stays the same', () => {
  const p = reassignPlan({ productId: 'x', fromId: 'a', short: 3, target: { id: 'b', qty: 10 } });
  assert.deepEqual(p.moves, [{ productId: 'x', batchId: 'a', qty: 3 }, { productId: 'x', batchId: 'b', qty: -3 }]);
  assert.equal(p.left, 0);
  assert.deepEqual([reassignPlan({ productId: 'x', fromId: 'a', short: 3, target: { id: 'b', qty: 2 } }).qty, reassignPlan({ productId: 'x', fromId: 'a', short: 3, target: { id: 'b', qty: 2 } }).left], [2, 1]);
  assert.ok(reassignPlan({ productId: 'x', fromId: 'a', short: 0, target: { id: 'b', qty: 2 } }).error); // done already on another device
  assert.ok(reassignPlan({ productId: 'x', fromId: 'a', short: 1, target: { id: 'a', qty: 2 } }).error);
});
ok('batches to choose from: in stock, not expired, soonest first', () => {
  assert.deepEqual(reassignTargets([B, { ...A, id: 'c' }, { id: 'e', qty: 5, expiry: '2020-01-01' }, { id: 'z', qty: 0 }, { ...A, id: 'neg', qty: -3 }], 'neg', inDays(0)).map((b) => b.id), ['c', 'b']);
});
ok('a reassignment is not counted as lost stock; a one-sided one is', () => {
  const m = (o) => ({ id: Math.random().toString(), type: 'Adjustment', reason: REASSIGN, ref: 'RB-1', productId: 'x', branchId: 'main', date: new Date().toISOString(), ...o });
  assert.equal(balancedReassigns([m({ qty: 3 }), m({ qty: -3 })]).size, 1);
  assert.equal(balancedReassigns([m({ qty: -3 })]).size, 0);
  const lost = (list) => JSON.stringify(shrinkage(list, { costOf: () => 100 }));
  assert.equal(lost([m({ qty: 3 }), m({ qty: -3 })]), lost([]));
  assert.notEqual(lost([m({ qty: -3 })]), lost([]));
});
console.log(`${passed} passed, 0 failed`);
