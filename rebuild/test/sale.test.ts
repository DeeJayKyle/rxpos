// Device database and the atomic sale (matrix A3, A4, A13, B15; brief §4 and §12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
// @ts-ignore -- the live cloud's write policy, plain JavaScript, imported read-only
import { decide, movementSignOk } from '../../worker/policy.js';
// @ts-ignore
import { saleTax } from '../../src/tax.js';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate, SCHEMA_VERSION, SchemaError } from '../src/data/schema.ts';
import type { Sql } from '../src/data/sql.ts';
import { getRecord, listRecords, pendingOps, putMovement, putRecord, stockByBatch } from '../src/data/records.ts';
import { recordSale, SaleRefused, type SaleCtx, type SaleInput } from '../src/data/sale.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
const T0 = '2026-12-02T09:00:00.000Z';

/** A fictional pharmacy: one branch, paracetamol in two batches (the earlier one expires first), amoxicillin expired */
function seed(db: Sql) {
  migrate(db);
  const w = { txn: 'seed', at: T0, uid: randomUUID };
  putRecord(db, w, 'branches', { id: 'main', name: 'Main', code: 'MAI' });
  putRecord(db, w, 'products', { id: 'para', name: 'Paracetamol 500mg', price: 500 });
  putRecord(db, w, 'products', { id: 'amox', name: 'Amoxicillin 250mg', price: 1200 });
  putRecord(db, w, 'batches', { id: 'p-late', productId: 'para', batch: 'PL1', expiry: '2028-06-30', cost: 200 });
  putRecord(db, w, 'batches', { id: 'p-soon', productId: 'para', batch: 'PS1', expiry: '2027-01-31', cost: 180 });
  putRecord(db, w, 'batches', { id: 'a-old', productId: 'amox', batch: 'AX0', expiry: '2026-11-30', cost: 600 });
  putMovement(db, w, { productId: 'para', batchId: 'p-late', branchId: 'main', qty: toMicro(20), type: 'Purchase', ref: 'GRN-1', user: 'Seed' });
  putMovement(db, w, { productId: 'para', batchId: 'p-soon', branchId: 'main', qty: toMicro(5), type: 'Purchase', ref: 'GRN-1', user: 'Seed' });
  putMovement(db, w, { productId: 'amox', batchId: 'a-old', branchId: 'main', qty: toMicro(10), type: 'Purchase', ref: 'GRN-1', user: 'Seed' });
  db.exec('DELETE FROM outbox'); // the seed is "already synced"
}

function ctx(over: Partial<SaleCtx> = {}): SaleCtx {
  return {
    user: { id: 'u-cash', name: 'Cashier One', role: role('cashier') }, branchId: 'main', till: 3, decimals: 0,
    today: '2026-12-02', now: T0, uid: randomUUID, ...over,
  };
}
const sale = (over: Partial<SaleInput> = {}): SaleInput => ({
  id: randomUUID(), type: 'retail', payment: 'Cash', paid: 3500 as Minor,
  lines: [{ productId: 'para', name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(7) }], ...over,
});
const fresh = () => { const db = openNodeSqlite(); seed(db); return db; };
const counts = (db: Sql) => ({
  sales: listRecords(db, 'sales').length, ledger: db.get<{ n: number }>('SELECT COUNT(*) n FROM stock_ledger')?.n,
  outbox: pendingOps(db), counter: getRecord(db, 'counters', 'till-3')?.['R'] ?? 0,
});

test('migrations: a new database reaches the current version, a second run changes nothing, a newer one is refused', () => {
  const db = openNodeSqlite();
  assert.equal(migrate(db), 0);
  assert.equal(migrate(db), SCHEMA_VERSION);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  assert.throws(() => migrate(db), SchemaError);
});

test('a sale stores the sale, FEFO movements, its number and every outbox op under one txn', () => {
  const db = fresh();
  const { sale: s, duplicate } = recordSale(db, ctx(), sale());
  assert.equal(duplicate, false);
  assert.equal(s['number'], 'R-MAI-03-000001');
  assert.equal(s['total'], 3500);
  // 5 from the batch expiring first, then 2 from the later one
  assert.deepEqual((s['items'] as { alloc: unknown[] }[])[0]?.alloc, [
    { batchId: 'p-soon', qty: 5, batch: 'PS1', expiry: '2027-01-31' },
    { batchId: 'p-late', qty: 2, batch: 'PL1', expiry: '2028-06-30' },
  ]);
  const stock = stockByBatch(db, 'para', 'main');
  assert.equal(stock.get('p-soon'), 0);
  assert.equal(stock.get('p-late'), toMicro(18));
  const ops = db.all<{ t: string; txn: string }>('SELECT t, txn FROM outbox ORDER BY seq');
  assert.deepEqual(ops.map((o) => o.t).sort(), ['counters', 'movements', 'movements', 'sales']);
  assert.equal(new Set(ops.map((o) => o.txn)).size, 1, 'one txn: the cloud receives the sale and its stock together');
  assert.equal(recordSale(db, ctx(), sale()).sale['number'], 'R-MAI-03-000002');
});

test('a failure at any write leaves nothing: no sale, no movement, no op, no number used', () => {
  // fail the Nth write of the sale, for every N: the database must look exactly as before each time
  for (let failAt = 1; failAt <= 8; failAt++) {
    const db = fresh();
    const before = counts(db);
    let n = 0;
    const faulty: Sql = { ...db, run: (sql, ...p) => { if (/^\s*INSERT/i.test(sql) && ++n === failAt) throw new Error('power cut'); return db.run(sql, ...p); } };
    assert.throws(() => recordSale(faulty, ctx(), sale()), /power cut/, `write ${failAt}`);
    assert.deepEqual(counts(db), before, `after a failure at write ${failAt}`);
    assert.equal(stockByBatch(db, 'para', 'main').get('p-soon'), toMicro(5));
  }
});

test('the same sale id twice (double tap, retry after a crash) is recorded once', () => {
  const db = fresh();
  const input = sale();
  const a = recordSale(db, ctx(), input);
  const b = recordSale(db, ctx(), input);
  assert.equal(b.duplicate, true);
  assert.equal(b.sale['number'], a.sale['number']);
  assert.equal(counts(db).sales, 1);
  assert.equal(stockByBatch(db, 'para', 'main').get('p-late'), toMicro(18));
});

test('a committed sale and its outbox survive closing and reopening the database file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rxpos-next-'));
  try {
    const file = join(dir, 'pharmacy.db');
    const db1 = openNodeSqlite(file);
    seed(db1);
    recordSale(db1, ctx(), sale());
    db1.close();
    const db2 = openNodeSqlite(file);
    migrate(db2);
    assert.equal(listRecords(db2, 'sales').length, 1);
    assert.equal(pendingOps(db2), 4);
    db2.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('refusals store nothing: no permission, discount without permission, empty basket, underpaid cash, no till', () => {
  const db = fresh();
  const before = counts(db);
  const nobody = { id: 'u-x', name: 'Visitor', role: { id: 'custom', permissions: [] } };
  assert.throws(() => recordSale(db, ctx({ user: nobody }), sale()), SaleRefused);
  assert.throws(() => recordSale(db, ctx(), sale({ discount: 100 as Minor })), /discounts/);
  assert.throws(() => recordSale(db, ctx(), sale({ lines: [] })), /empty/);
  assert.throws(() => recordSale(db, ctx(), sale({ tendered: 3000 as Minor })), /Amount tendered is less than the total/);
  assert.throws(() => recordSale(db, ctx(), sale({ payment: 'Cheque' })), /not one of this pharmacy's payment methods/);
  assert.throws(() => recordSale(db, ctx(), sale({ type: 'wholesale' })), /wholesale/);
  assert.throws(() => recordSale(db, ctx({ till: 0 }), sale()), /till number/);
  assert.deepEqual(counts(db), before);
});

test('expired stock is skipped; selling it needs a reason and is audited', () => {
  const db = fresh();
  const line = { productId: 'amox', name: 'Amoxicillin 250mg', price: 1200 as Minor, qty: toMicro(1) };
  const plain = recordSale(db, ctx(), sale({ paid: 1200 as Minor, lines: [line] })).sale;
  // nothing sellable: booked unbatched (stock goes negative there and the oversold check flags it), never from the expired batch
  assert.deepEqual((plain['items'] as { alloc: { batchId: unknown }[] }[])[0]?.alloc.map((a) => a.batchId), [null]);
  assert.throws(() => recordSale(db, ctx(), sale({ paid: 1200 as Minor, lines: [{ ...line, allowExpired: { reason: ' ' } }] })), /reason/);
  const ok = recordSale(db, ctx(), sale({ paid: 1200 as Minor, lines: [{ ...line, allowExpired: { reason: 'Pharmacist confirmed: patient informed' } }] })).sale;
  assert.equal((ok['items'] as { alloc: { batchId: unknown }[] }[])[0]?.alloc[0]?.batchId, 'a-old');
  assert.ok(listRecords(db, 'audit').some((a) => a['action'] === 'Expired stock sold'));
});

test('selling more than the shelf holds keeps the sale and shows negative stock (offline oversell)', () => {
  const db = fresh();
  recordSale(db, ctx(), sale({ paid: 15000 as Minor, lines: [{ productId: 'para', name: 'P', price: 500 as Minor, qty: toMicro(30) }] }));
  const total = [...stockByBatch(db, 'para', 'main').values()].reduce((a, b) => a + b, 0);
  assert.equal(total, toMicro(-5));
});

test('append-only is enforced by the database', () => {
  const db = fresh();
  recordSale(db, ctx({ user: { id: 'u-m', name: 'Manager', role: role('manager') } }), sale({ discount: 100 as Minor, paid: 3400 as Minor }));
  assert.throws(() => db.run('UPDATE stock_ledger SET qty_micro = 1'), /append-only/);
  assert.throws(() => db.run('DELETE FROM stock_ledger'), /append-only/);
  assert.throws(() => db.run("UPDATE records SET data = '{}' WHERE t = 'movements'"), /append-only/);
  assert.throws(() => db.run("DELETE FROM records WHERE t = 'audit'"), /append-only/);
});

test('VAT per item as today (src/tax.js saleTax): each medicine by its category, added to the price, discount shared', () => {
  const db = fresh();
  const w = { txn: 't', at: '2026-12-02T08:00:00.000Z', uid: randomUUID };
  putRecord(db, w, 'products', { id: 'para', name: 'Paracetamol 500mg', price: 500, taxCategory: 'exempt' });
  putRecord(db, w, 'products', { id: 'cream', name: 'Body cream (fictional)', price: 1000, taxCategory: 'standard' });
  putRecord(db, w, 'batches', { id: 'c1', productId: 'cream', batch: 'C1', expiry: '2028-01-31', cost: 500 });
  putMovement(db, w, { productId: 'cream', batchId: 'c1', branchId: 'main', qty: toMicro(10), type: 'Purchase', ref: 'GRN-1', user: 't' });
  const lines = [{ productId: 'para', name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(2) }, { productId: 'cream', name: 'Body cream (fictional)', price: 1000 as Minor, qty: toMicro(2) }];
  const vat = { taxRate: 18 };
  // 3000 − 300 discount, shared 100 / 200; VAT 18% of the cream's 1800 = 324; total 3024
  const manager = { id: 'u-man', name: 'Manager One', role: role('manager') };
  const s = recordSale(db, ctx({ settings: vat, user: manager }), sale({ lines, discount: 300 as Minor, paid: 3024 as Minor })).sale;
  const live = saleTax([{ price: 500, qty: 2, taxCategory: 'exempt' }, { price: 1000, qty: 2, taxCategory: 'standard' }], { discount: 300, standardRate: 18, decimals: 0 });
  assert.deepEqual([s['subtotal'], s['discount'], s['tax'], s['total'], s['taxRate']], [3000, 300, live.tax, 3000 - 300 + live.tax, 18]);
  assert.equal(live.tax, 324);
  assert.deepEqual(s['taxBreakdown'], live.breakdown);
  assert.deepEqual((s['items'] as { taxCategory: string; tax: number }[]).map((i) => [i.taxCategory, i.tax]), [['exempt', 0], ['standard', 324]]);
  // a medicine not yet classified follows the pharmacy's default (standard until it is changed), as live
  putRecord(db, w, 'products', { id: 'para', name: 'Paracetamol 500mg', price: 500 });
  const one = { lines: [{ productId: 'para', name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(1) }] };
  assert.equal(recordSale(db, ctx({ settings: { taxRate: 18, defaultTaxCategory: 'exempt' } }), sale({ ...one, paid: 500 as Minor })).sale['tax'], 0);
  assert.equal(recordSale(db, ctx({ settings: vat }), sale({ ...one, paid: 590 as Minor })).sale['tax'], 90);
  // no VAT rate (not registered): nothing charged, categories still kept
  const n = recordSale(db, ctx(), sale()).sale;
  assert.deepEqual([n['tax'], n['total'], n['taxRate']], [0, 3500, 0]);
});

test('the live cloud\'s write policy accepts what the rebuild writes (wire compatibility)', async () => {
  const db = fresh();
  const cashier = role('cashier');
  const { sale: s } = recordSale(db, ctx(), sale());
  const can = (p: string) => (cashier.permissions as readonly string[]).includes(p);
  assert.deepEqual(await decide({ t: 'sales', id: s.id, rec: s }, null, 'cashier', can), { ok: true });
  // a re-send of the same sale is accepted; a changed total from a cashier is refused
  assert.deepEqual(await decide({ t: 'sales', id: s.id, rec: s }, s, 'cashier', can), { ok: true });
  assert.equal((await decide({ t: 'sales', id: s.id, rec: { ...s, total: 1 } }, s, 'cashier', can)).ok, false);
  for (const m of listRecords(db, 'movements').filter((x) => x['type'] === 'Sale')) {
    assert.equal(movementSignOk(m), true);
    assert.deepEqual(await decide({ t: 'movements', id: m.id, rec: m }, null, 'cashier', can), { ok: true });
  }
});
