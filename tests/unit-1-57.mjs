// 1.57: a delivery always goes with its stock, price history, the mini count, supplier scores, branches, refunds and
// discounts by person, notes between shifts, the safe, a locked month and the month's email. Fictional data only.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { resendOrder } from '../src/deliverystock.ts';
import { priceDiff, notePrices, takePrices, typedPrice, howOf } from '../src/pricelog.ts';
import { pickMini, miniSize, lastCounted } from '../src/minicount.ts';
import { supplierScores } from '../src/supplierscore.ts';
import { moveBeforeExpiry } from '../src/branchexpiry.ts';
import { compareBranches } from '../src/branchcompare.ts';
import { staffChecks, removedBy } from '../src/staffchecks.ts';
import { notesFor, noteKey } from '../src/shiftnotes.ts';
import { SAFE, shiftCash, isSafeMove } from '../src/cashmoves.ts';
import { entriesOf } from '../src/balances.ts';
import { closedSet, inClosedDay } from '../src/dayclose.ts';
import { yesterdayOpen } from '../src/morning.ts';
import { decide, KNOWN_TABLES } from '../worker/policy.ts';
import { closedDayVerdict } from '../worker/syncrules.ts';
import { lastMonth, monthlyDue, monthlyReports } from '../worker/monthly.ts';
import { keeps } from '../src/historywindow.ts';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

await ok('a delivery is queued with its batches and stock lines, stock first, as one action', () => {
  const ch = (t, id, rec) => ({ t, id, rec: { id, ...rec }, at: 'x' });
  const all = [ch('sales', 's1', {}), ch('purchases', 'p1', { number: 'GRN-1', invoice: 'INV9', items: [{ productId: 'a', batchId: 'b1' }, { productId: 'c', batchId: 'b2' }] }),
    ch('purchases', 'p2', { number: 'GRN-2', stockIds: ['m3'], items: [{ productId: 'a', batchId: 'b3' }] }),
    ch('batches', 'b1', {}), ch('batches', 'b2', {}), ch('batches', 'b3', {}), ch('movements', 'm1', { type: 'Purchase', ref: 'INV9', productId: 'a', batchId: 'b1' }),
    ch('movements', 'm2', { type: 'Purchase', ref: 'INV9', productId: 'c', batchId: 'b2' }), ch('movements', 'm3', { type: 'Purchase', ref: 'other', productId: 'a', batchId: 'b3' }), ch('movements', 'm4', { type: 'Sale', ref: 'S', productId: 'a', batchId: 'b1' })];
  let n = 0; const out = resendOrder(all, () => 't' + ++n);
  assert.equal(out.length, all.length); assert.equal(new Set(out.map((o) => o.ch)).size, all.length);
  const g = (id) => { const t = out.find((o) => o.ch.id === id).txn; return out.filter((o) => o.txn === t).map((o) => o.ch.id); };
  assert.deepEqual(g('p1'), ['b1', 'm1', 'b2', 'm2', 'p1'].sort((x, y) => g('p1').indexOf(x) - g('p1').indexOf(y))); assert.equal(g('p1').length, 5); assert.equal(g('p1').at(-1), 'p1');
  assert.deepEqual(g('p2'), ['b3', 'm3', 'p2']); assert.deepEqual(g('m4'), ['m4']);
});
await ok('price history: from the first value to the last, and a first price is not a change', () => {
  assert.deepEqual(priceDiff({ price: 0 }, { id: 'a', price: 500 }), []); assert.deepEqual(priceDiff(undefined, { id: 'a', price: 5 }), []);
  const d = {}; notePrices(d, { id: 'a', name: 'X', price: 100, cost: 50 }, { id: 'a', name: 'X', price: 200, cost: 50 }); notePrices(d, { id: 'a', name: 'X', price: 200 }, { id: 'a', name: 'X', price: 300 });
  assert.deepEqual(takePrices(d), [{ productId: 'a', name: 'X', k: 'price', from: 100, to: 300 }]); assert.deepEqual(takePrices(d), []);
  notePrices(d, { id: 'a', price: 100 }, { id: 'a', price: 200 }); notePrices(d, { id: 'a', price: 200 }, { id: 'a', price: 100 }); assert.deepEqual(takePrices(d), []);
  assert.equal(howOf('#/quick-edit?x=1'), 'Edit prices'); assert.equal(howOf(''), 'RxPOS');
});
await ok('typed prices round to the nearest step, never to nothing or below cost', () => {
  const s = { roundTyped: true, priceRound: 100 };
  assert.equal(typedPrice(1240, s, 900), 1200); assert.equal(typedPrice(1250, s, 900), 1300); assert.equal(typedPrice(30, s), 100); assert.equal(typedPrice(1240, s, 1230), 1300);
  assert.equal(typedPrice(1240, { priceRound: 100 }), 1240); assert.equal(typedPrice(1240, { roundTyped: true, priceRound: 0 }), 1240); assert.equal(typedPrice(0, s), 0); assert.equal(typedPrice('', s), 0);
});
await ok('the price log is written once by those who may change prices, and read by those who see costs', async () => {
  const r = { id: 'c', productId: 'p' };
  assert.ok(KNOWN_TABLES.has('priceChanges'));
  assert.equal((await decide({ t: 'priceChanges', id: 'c', rec: r }, null, 'x', (p) => p === 'prices.edit')).ok, true);
  assert.equal((await decide({ t: 'priceChanges', id: 'c', rec: r }, null, 'x', (p) => p === 'pos.sell')).ok, false);
  assert.equal(keeps('priceChanges', { date: '2020-01-01T00:00:00.000Z' }, '2026-01-01T00:00:00.000Z'), false);
});
await ok('mini count: fast and costly first, counted ones rest, the same on every device', () => {
  const ps = Array.from({ length: 30 }, (_, i) => ({ id: 'p' + i, name: 'M' + String(i).padStart(2, '0'), stock: i === 29 ? 0 : 10 }));
  const o = { sold: new Map([['p3', 90], ['p4', 80]]), value: (p) => (p.id === 'p7' ? 1e6 : p.id === 'p3' ? 5e5 : 10), counted: new Map([['p4', '2026-12-20T08:00:00Z']]), today: '2026-12-30', size: 10 };
  const a = pickMini(ps, o).map((p) => p.id);
  assert.equal(a.length, 10); assert.equal(a[0], 'p3'); assert.ok(a.includes('p7')); assert.ok(!a.includes('p4') && !a.includes('p29'));
  assert.deepEqual(pickMini(ps.slice().reverse(), o).map((p) => p.id).slice(0, 2), a.slice(0, 2));
  assert.deepEqual(pickMini(ps.slice(4, 5), o).map((p) => p.id), ['p4']); // nothing else is due
  assert.equal(miniSize({}), 10); assert.equal(miniSize({ miniCount: '0' }), 0); assert.equal(miniSize({ miniCount: '' }), 10);
  assert.equal(lastCounted([{ productId: 'a', branchId: 'x', at: '2' }, { productId: 'a', branchId: 'x', at: '1' }], 'x').get('a'), '2');
});
await ok('supplier scorecard: days from sent, what came short, how prices moved', () => {
  const ps = [{ id: 'd1', supplierId: 's', supplierName: 'Abc', date: '2026-12-05', total: 100, items: [{ productId: 'a', name: 'A', qty: 80, cost: 100 }] }, { id: 'd2', supplierId: 's', supplierName: 'Abc', date: '2026-12-20', total: 50, items: [{ productId: 'a', name: 'A', qty: 10, cost: 110 }] }];
  const [r] = supplierScores(ps, [{ id: 'o', purchaseId: 'd1', date: '2026-11-01', sentAt: '2026-12-01T09:00:00Z', items: [{ productId: 'a', name: 'A', qty: 100 }] }]);
  assert.deepEqual([r.deliveries, r.total, r.days, r.timed, r.shortPct, r.move], [2, 150, 4, 1, 20, 10]); assert.equal(r.shortLines[0], 'A: 20 of 100');
  assert.equal(supplierScores(ps, [])[0].days, null);
});
await ok('stock expiring here that sells at another branch', () => {
  const sales = [{ branchId: 'b', date: day(-5) + 'T10:00:00Z', items: [{ id: 'p', qty: 60 }] }, { branchId: 'main', date: day(-5) + 'T10:00:00Z', items: [{ id: 'p', qty: 6 }] }];
  const go = (there) => moveBeforeExpiry({ products: [{ id: 'p', name: 'P', stock: 50, cost: 10 }], batchesOf: () => [{ qty: 50, expiry: day(60) }], branchId: 'main', others: [{ id: 'b' }], stockAt: () => there, sales });
  const [x] = go(0); assert.equal(x.toId, 'b'); assert.ok(x.qty >= 40 && x.qty <= 45, x.qty); assert.deepEqual(go(500), []);
});
await ok('branches side by side; a refund, a discount and removed items under who did it', () => {
  const db = { branches: [{ id: 'main', name: 'A' }, { id: 'b', name: 'B' }], products: [{ id: 'p', cost: 10 }], batches: [], sales: [{ branchId: 'b', date: 'd', total: 100, items: [{ id: 'p', qty: 2, cost: 30 }] }, { date: 'd', total: 50, status: 'refunded', items: [] }], expenses: [{ date: 'd', amount: 20 }],
    movements: [{ productId: 'p', branchId: 'b', qty: -3, type: 'Expired write-off', date: '2026-12-05T00:00:00Z' }] };
  const [a, b] = compareBranches(db, () => true, { from: '2026-12-01T00:00:00Z', to: '2027-01-01T00:00:00Z' });
  assert.deepEqual([a.revenue, a.expenses, a.left], [0, 20, -20]); assert.deepEqual([b.revenue, b.profit, b.losses, b.left], [100, 40, 30, 10]);
  const edit = { at: 'd', by: 'Bob', reason: 'typo', before: { total: 1500, items: '2× Panadol 500mg @ 500, 1× Vitamin C, 1000mg @ 500' }, after: { total: 1000, items: '2× Panadol 500mg @ 500' } };
  assert.deepEqual(removedBy(edit), { amount: 500, text: 'Vitamin C, 1000mg ×1' }); assert.equal(removedBy({ before: edit.after, after: edit.before }), null);
  const { people, list } = staffChecks([{ id: '1', number: 'S1', date: 'd', cashier: 'Ann', total: 1000, discount: 100, items: [], edits: [edit] }, { id: '2', number: 'S2', date: 'd', cashier: 'Ann', total: 300, status: 'refunded', refundedAt: 'd', refundedBy: 'Bob', refundReason: 'wrong', items: [] }, { id: '3', returnOf: '1', date: 'd', cashier: 'Ann', total: -200, items: [] }], () => true);
  const P = Object.fromEntries(people.map((p) => [p.name, p]));
  assert.deepEqual([P.Ann.discountValue, P.Ann.refundValue, P.Bob.refundValue, P.Bob.removedValue, P.Bob.sold], [100, 200, 300, 500, 0]); assert.equal(list.length, 4);
});
await ok('notes between shifts: once, to the next person, at the same branch', () => {
  const now = Date.parse('2026-12-30T10:00:00Z');
  const a = { id: 'a', user: 'Ann', branchId: 'main', openedAt: '2026-12-30T05:00:00Z', closedAt: '2026-12-30T09:00:00Z', handover: 'Call supplier', handoverAt: '2026-12-30T09:00:00Z' };
  const b = { id: 'b', branchId: 'main', openedAt: '2026-12-30T09:30:00Z' };
  assert.equal(notesFor([a, b], b, now)[0].text, 'Call supplier'); assert.deepEqual(notesFor([a, b], { ...b, readNotes: [noteKey(a)] }, now), []);
  assert.deepEqual(notesFor([a, b], { ...b, branchId: 'x' }, now), []); assert.deepEqual(notesFor([a], { ...b, openedAt: '2026-12-30T08:00:00Z' }, now), []);
  const c = { id: 'c', branchId: 'main', openedAt: '2026-12-30T09:45:00Z' }; assert.deepEqual(notesFor([a, { ...b, readNotes: [noteKey(a)] }, c], c, now), []); assert.equal(notesFor([a, b, c], c, now).length, 1);
  assert.deepEqual(notesFor([a, b], b, now + 5 * 864e5), []); assert.deepEqual(notesFor([a], null), []);
});
await ok('cash moved to the safe leaves the drawer but stays in Cash at hand', () => {
  const m = { id: 'm', kind: 'out', reason: SAFE, amount: 300, shiftId: 's', date: '2026-12-30T10:00:00Z' }; assert.ok(isSafeMove(m)); assert.ok(!isSafeMove({ ...m, kind: 'in' }));
  assert.equal(shiftCash({ cashMoves: [m] }, { id: 's', user: 'A', openedAt: '2026-12-30T08:00:00Z', float: 1000 }, '2026-12-30T12:00:00Z', (d) => String(d).slice(0, 10)).expected, 700);
  assert.equal(entriesOf('cashMoves', m).length, 0); assert.ok(entriesOf('cashMoves', { ...m, reason: 'Other' }).length > 0);
});
await ok('a locked month protects its days; unlocking is an administrator’s', async () => {
  const c = { id: 'main:2026-11', branchId: 'main', day: '2026-11', open: false }, set = closedSet([c]), dayOf = (d) => String(d).slice(0, 10), local = (r) => dayOf(r);
  assert.ok(inClosedDay({ date: '2026-11-15' }, set, dayOf)); assert.ok(!inClosedDay({ date: '2026-12-01' }, set, dayOf)); assert.ok(!inClosedDay({ date: '2026-11-15', branchId: 'b' }, set, dayOf)); assert.ok(!inClosedDay({ date: '2026-11-15' }, closedSet([{ ...c, open: true }]), dayOf));
  const old = { id: 'e', date: '2026-11-15', amount: 5 };
  assert.equal(closedDayVerdict({ t: 'expenses', id: 'e', rec: { ...old, amount: 6 } }, old, set, local), 'refuse'); assert.equal(closedDayVerdict({ t: 'expenses', id: 'e', deleted: true }, old, set, local), 'refuse');
  assert.equal(closedDayVerdict({ t: 'expenses', id: 'n', rec: { id: 'n', date: '2026-11-15' } }, null, set, local), 'late');
  const can = (p) => p === 'day.close';
  assert.equal((await decide({ t: 'dayCloses', id: c.id, rec: c }, null, 'manager', can)).ok, true); assert.equal((await decide({ t: 'dayCloses', id: c.id, rec: { ...c, open: true } }, c, 'manager', can)).ok, false); assert.equal((await decide({ t: 'dayCloses', id: c.id, rec: { ...c, open: true } }, c, 'admin', can)).ok, true);
  assert.equal(yesterdayOpen([{ day: '2026-10-01', open: false }, c], [{ date: '2026-11-30' }], 'main', '2026-11-30', dayOf), false);
});
await ok('the month’s email: last month’s figures, the balances of its end, only where switched on', async () => {
  const at = new Date('2027-01-01T04:05:00Z'); assert.ok(monthlyDue(at)); assert.ok(!monthlyDue(new Date('2027-01-02T04:05:00Z'))); assert.ok(!monthlyDue(new Date('2027-01-01T07:05:00Z')));
  assert.deepEqual(lastMonth(at), { ym: '2026-12', from: '2026-12-01', to: '2027-01-01', startIso: '2026-11-30T21:00:00.000Z', endIso: '2026-12-31T21:00:00.000Z' });
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE tenants (id TEXT, name TEXT, status TEXT); CREATE TABLE records (tenant TEXT, k TEXT, t TEXT, id TEXT, rec TEXT, deleted INT DEFAULT 0, seq INTEGER PRIMARY KEY AUTOINCREMENT)');
  sql.prepare('INSERT INTO tenants VALUES (?,?,?)').run('t', 'Sample Pharmacy', 'active');
  const rec = (t, id, r) => sql.prepare('INSERT INTO records (tenant,k,t,id,rec) VALUES (?,?,?,?,?)').run('t', t + '|' + id, t, id, JSON.stringify({ id, ...r }));
  const stmt = (q, a = []) => ({ bind: (...x) => stmt(q, x), all: async () => { const s = sql.prepare(q); s.setAllowUnknownNamedParameters?.(true); return { results: s.all(Object.fromEntries(a.map((v, i) => ['?' + (i + 1), v]))) }; }, first: async () => (await stmt(q, a).all()).results[0] });
  const env = { DB: { prepare: (q) => stmt(q) } };
  rec('settings', 'settings', { name: 'Sample Pharmacy', currency: 'UGX', summaryEmails: 'owner@example.com' });
  rec('products', 'p', { name: 'Med', cost: 100 });
  rec('movements', 'm1', { productId: 'p', batchId: 'b', qty: 50, type: 'Purchase', date: '2026-12-02T09:00:00Z' }); rec('batches', 'b', { productId: 'p', cost: 120 });
  rec('sales', 's1', { date: '2026-12-10T09:00:00Z', total: 5000, customerId: 'c', payment: 'Credit', paid: 0, items: [{ id: 'p', name: 'Med', qty: 10, price: 500, cost: 120 }] });
  rec('movements', 'm2', { productId: 'p', batchId: 'b', qty: -10, type: 'Sale', date: '2026-12-10T09:00:00Z' });
  rec('sales', 's0', { date: '2026-11-10T09:00:00Z', total: 2500, payment: 'Cash', items: [{ id: 'p', name: 'Med', qty: 5, price: 500, cost: 120 }] });
  rec('sales', 's2', { date: '2027-01-01T03:00:00Z', total: 99999, payment: 'Cash', items: [] }); rec('expenses', 'e', { date: '2026-12-31', amount: 1000 });
  const run = (o = {}) => monthlyReports(env, { now: at, dry: true, epochOf: async () => '0', ...o });
  assert.deepEqual(await run(), []);
  const [r] = await run({ tenantId: 't' }); assert.ok(!r.error, r.error);
  assert.match(r.text, /December 2026/); assert.match(r.text, /Sales after refunds: UGX 5,000 \(up 100% on November\)/); assert.match(r.text, /Expenses: UGX 1,000/); assert.match(r.text, /Customers owe you: UGX 5,000 \(1 customer\)/); assert.match(r.text, /at cost: UGX 4,800/); assert.ok(!/99,999/.test(r.text));
  sql.exec("UPDATE records SET rec = json_set(rec, '$.monthlyReport', json('true')) WHERE t = 'settings'"); assert.equal((await run()).length, 1);
});
console.log(`\n${passed} passed, 0 failed`);
