// Everyday operations (matrix B1, B3, B5, B10–B12, A15, A18, C1, C2, D1): receive, adjust, count, return, shifts, expenses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// @ts-ignore -- live modules, plain JavaScript, imported read-only
import { decide, movementSignOk } from '../../worker/policy.js';
// @ts-ignore
import { planReturn, returnRecord, returnFindings } from '../../src/returns.js';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import type { Sql } from '../src/data/sql.ts';
import { getRecord, listRecords, pendingOps, putRecord, stockByBatch } from '../src/data/records.ts';
import { recordSale, type SaleCtx } from '../src/data/sale.ts';
import { addExpense, adjustStock, closeShift, openShift, postCount, receiveStock, Refused, returnableLines, returnSale, saveParty, saveProduct } from '../src/data/ops.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
const T0 = '2026-12-02T09:00:00.000Z';
const ctx = (r = 'manager', over: Partial<SaleCtx> = {}): SaleCtx => ({
  user: { id: 'u-' + r, name: r[0]!.toUpperCase() + r.slice(1) + ' One', role: role(r) }, branchId: 'main', till: 2, decimals: 0,
  today: '2026-12-02', now: T0, uid: randomUUID, ...over,
});
const canOf = (r: string) => (p: string) => r === 'admin' || (role(r).permissions as readonly string[]).includes(p);
const stock = (db: Sql, pid: string) => [...stockByBatch(db, pid, 'main').values()].reduce((a, b) => a + b, 0) / 1e6;

function fresh() {
  const db = openNodeSqlite();
  migrate(db);
  putRecord(db, { txn: 's', at: T0, uid: randomUUID }, 'branches', { id: 'main', name: 'Main', code: 'MAI' });
  db.exec('DELETE FROM outbox');
  const sup = saveParty(db, ctx(), 'suppliers', { name: 'Fictional Supplies Ltd' });
  const para = saveProduct(db, ctx(), { name: 'Paracetamol 500mg', price: 500 as Minor, cost: 200 as Minor });
  const amox = saveProduct(db, ctx(), { name: 'Amoxicillin 250mg', price: 1200 as Minor, cost: 600 as Minor });
  receiveStock(db, ctx(), { supplierId: sup.id, invoice: 'INV-1', date: '2026-12-01', paid: 0 as Minor, lines: [
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(5), cost: 180 as Minor, batch: 'PS1', expiry: '2027-01-31' },
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(20), cost: 200 as Minor, batch: 'PL1', expiry: '2028-06-30' },
    { productId: amox.id, name: 'Amoxicillin 250mg', qty: toMicro(10), cost: 600 as Minor, batch: 'AX1', expiry: '2027-08-31' },
  ] });
  return { db, sup, para, amox };
}

test('receiving stock: one GRN, a batch per line, Purchase movements, all under one txn, accepted by the live cloud', async () => {
  const { db, para, amox } = fresh();
  assert.equal(stock(db, para.id), 25);
  assert.equal(stock(db, amox.id), 10);
  const p = listRecords(db, 'purchases')[0]!;
  assert.equal(p['number'], 'GRN-MAI-02-000001');
  assert.equal(p['total'], 5 * 180 + 20 * 200 + 10 * 600);
  const txns = db.all<{ n: number }>("SELECT COUNT(DISTINCT txn) n FROM outbox WHERE t IN ('purchases', 'movements', 'batches')");
  assert.equal(txns[0]!.n, 1);
  for (const m of listRecords(db, 'movements')) {
    assert.equal(movementSignOk(m), true);
    assert.deepEqual(await decide({ t: 'movements', id: m.id, rec: m }, null, 'manager', canOf('manager')), { ok: true });
  }
  assert.deepEqual(await decide({ t: 'purchases', id: p.id, rec: p }, null, 'manager', canOf('manager')), { ok: true });
  // the same batch number and expiry again is the same batch
  receiveStock(db, ctx(), { supplierId: 'x', invoice: 'INV-2', date: '2026-12-02', paid: 0 as Minor, lines: [{ productId: para.id, name: 'P', qty: toMicro(1), cost: 200 as Minor, batch: 'PL1', expiry: '2028-06-30' }] });
  assert.equal(listRecords(db, 'batches').filter((b) => b['productId'] === para.id).length, 2);
});

test('receiving refuses a cashier, a missing expiry and overpaying, and stores nothing', () => {
  const { db, para } = fresh();
  const before = pendingOps(db);
  const line = { productId: para.id, name: 'P', qty: toMicro(1), cost: 100 as Minor, batch: 'X', expiry: '2027-01-01' };
  assert.throws(() => receiveStock(db, ctx('cashier'), { supplierId: 's', invoice: '', date: '2026-12-02', paid: 0 as Minor, lines: [line] }), Refused);
  assert.throws(() => receiveStock(db, ctx(), { supplierId: 's', invoice: '', date: '2026-12-02', paid: 0 as Minor, lines: [{ ...line, expiry: '' }] }), Refused);
  assert.throws(() => receiveStock(db, ctx(), { supplierId: 's', invoice: '', date: '2026-12-02', paid: 101 as Minor, lines: [line] }), Refused);
  assert.equal(pendingOps(db), before);
  assert.equal(getRecord(db, 'counters', 'till-2')?.['GRN'], 1); // the failed ones used no number
});

test('adjusting stock needs a reason and cannot take a batch below zero', () => {
  const { db, amox } = fresh();
  const batch = listRecords(db, 'batches').find((b) => b['productId'] === amox.id)!;
  assert.throws(() => adjustStock(db, ctx(), { productId: amox.id, batchId: batch.id, qty: toMicro(-1), reason: '' }), Refused);
  assert.throws(() => adjustStock(db, ctx(), { productId: amox.id, batchId: batch.id, qty: toMicro(-11), reason: 'Damaged' }), /Only 10/);
  assert.throws(() => adjustStock(db, ctx('cashier'), { productId: amox.id, batchId: batch.id, qty: toMicro(-1), reason: 'Damaged' }), Refused);
  adjustStock(db, ctx(), { productId: amox.id, batchId: batch.id, qty: toMicro(-2), reason: 'Damaged' });
  assert.equal(stock(db, amox.id), 8);
  assert.ok(listRecords(db, 'audit').some((a) => a['action'] === 'Stock adjusted'));
});

test('a count posts only the differences, under its own SC number', () => {
  const { db, para } = fresh();
  const bs = listRecords(db, 'batches').filter((b) => b['productId'] === para.id);
  const rec = postCount(db, ctx(), bs.map((b) => ({ productId: para.id, batchId: b.id, expected: stockByBatch(db, para.id, 'main').get(b.id)!, counted: b['batch'] === 'PS1' ? toMicro(4) : stockByBatch(db, para.id, 'main').get(b.id)! })));
  assert.equal(rec['number'], 'SC-MAI-02-000001');
  assert.equal(rec['changed'], 1);
  assert.equal(stock(db, para.id), 24);
});

/** A sale over two batches with a discount, on credit (part paid), as the live app stores it */
function creditSale(db: Sql, pid: string) {
  return recordSale(db, ctx('pharmacist'), { id: randomUUID(), type: 'retail', payment: 'Credit', paid: 3000 as Minor, discount: 333 as Minor, customerId: 'c1', customerName: 'Fictional Client',
    lines: [{ productId: pid, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(7) }, { productId: 'amox', name: 'Amoxicillin 250mg', price: 1200 as Minor, qty: toMicro(1) }] }).sale;
}

test('returns match the live credit-note rules (src/returns.js) line for line, and the rest brings the sale to zero', async () => {
  const { db, para } = fresh();
  const s = creditSale(db, para.id);
  assert.equal(stock(db, para.id), 18);
  const steps = [[{ line: 0, qty: 3 }], [{ line: 0, qty: 2 }, { line: 1, qty: 1 }], [{ line: 0, qty: 2 }]];
  let liveRets: Record<string, unknown>[] = [];
  for (const picks of steps) {
    const plan = planReturn(s, liveRets, picks, 0);
    assert.equal(plan.ok, true);
    const live = returnRecord(s, plan, { reason: 'Wrong item' });
    const cn = returnSale(db, ctx(), s.id, picks.map((p) => ({ line: p.line, qty: toMicro(p.qty) })), 'Wrong item');
    for (const k of ['subtotal', 'discount', 'tax', 'total', 'paid', 'tendered', 'payment', 'returnOf', 'returnOfNumber', 'type', 'customerId', 'customerName', 'status', 'refundReason'])
      assert.deepEqual(cn[k], live[k], k);
    assert.deepEqual(cn['items'], live.items);
    assert.deepEqual(returnFindings(cn, s, liveRets), []); // the cloud's return check finds nothing wrong
    assert.deepEqual(await decide({ t: 'sales', id: cn.id, rec: cn }, null, 'manager', canOf('manager')), { ok: true });
    liveRets = [...liveRets, cn];
  }
  // everything back: the sale nets to zero, stock is where it started
  const all = listRecords(db, 'sales');
  assert.equal(all.reduce((a, x) => a + Number(x['total']), 0), 0);
  assert.equal(all.reduce((a, x) => a + Number(x['paid']), 0), 0);
  assert.equal(stock(db, para.id), 25);
  assert.ok(returnableLines(db, s.id).every((l) => l.left === 0));
  for (const m of listRecords(db, 'movements').filter((x) => x['type'] === 'Refund')) assert.equal(movementSignOk(m), true);
});

test('a return can never give back more than was sold, and a cashier may not return', () => {
  const { db, para } = fresh();
  const s = creditSale(db, para.id);
  assert.throws(() => returnSale(db, ctx('cashier'), s.id, [{ line: 0, qty: toMicro(1) }], 'x'), Refused);
  assert.throws(() => returnSale(db, ctx(), s.id, [{ line: 0, qty: toMicro(8) }], 'x'), /only 7 left/);
  returnSale(db, ctx(), s.id, [{ line: 0, qty: toMicro(7) }], 'x');
  assert.throws(() => returnSale(db, ctx(), s.id, [{ line: 0, qty: toMicro(1) }], 'x'), /nothing left/);
  assert.throws(() => returnSale(db, ctx(), s.id, [{ line: 0, qty: toMicro(1) }], ''), /reason/);
});

test('a shift closes with float + cash sales − cash returns − cash expenses, and the variance', () => {
  const { db, para } = fresh();
  const c = ctx('manager');
  openShift(db, c, 10000 as Minor);
  assert.throws(() => openShift(db, c, 0 as Minor), /already/);
  const s = recordSale(db, c, { id: randomUUID(), type: 'retail', payment: 'Cash', paid: 2500 as Minor, lines: [{ productId: para.id, name: 'P', price: 500 as Minor, qty: toMicro(5) }] }).sale;
  returnSale(db, c, s.id, [{ line: 0, qty: toMicro(1) }], 'Changed mind');
  addExpense(db, c, { date: T0, category: 'Transport', description: 'Boda to supplier', amount: 3000 as Minor, method: 'Cash' });
  assert.throws(() => addExpense(db, ctx('cashier'), { date: T0, category: 'X', description: 'y', amount: 1 as Minor, method: 'Cash' }), Refused);
  const closed = closeShift(db, c, 8900 as Minor);
  assert.equal(closed['expected'], 10000 + 2500 - 500 - 3000);
  assert.equal(closed['variance'], -100);
  assert.throws(() => closeShift(db, c, 0 as Minor), /no open shift/);
});

test('editing a medicine\'s price needs "Change prices"', () => {
  const { db, para } = fresh();
  const pharm = ctx('pharmacist');
  if (!(role('pharmacist').permissions as readonly string[]).includes('prices.edit') && (role('pharmacist').permissions as readonly string[]).includes('medicines.manage'))
    assert.throws(() => saveProduct(db, pharm, { id: para.id, name: 'Paracetamol 500mg', price: 600 as Minor }), /prices/);
  assert.throws(() => saveProduct(db, ctx('cashier'), { name: 'New', price: 1 as Minor }), Refused);
  const r = saveProduct(db, ctx('admin'), { id: para.id, name: 'Paracetamol 500mg', price: 600 as Minor });
  assert.equal(r['price'], 600);
  assert.equal(r['cost'], 200); // kept
});
