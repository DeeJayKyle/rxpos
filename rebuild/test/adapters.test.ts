// The same database contract on both adapters (risk R3): node:sqlite (tests, tools) and sqlite-wasm (the app).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { openWasmSqlite } from '../src/data/wasm-sqlite.ts';
import { migrate, SCHEMA_VERSION } from '../src/data/schema.ts';
import { putMovement, putRecord, stockByBatch, pendingOps } from '../src/data/records.ts';
import { recordSale } from '../src/data/sale.ts';
import type { Sql } from '../src/data/sql.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

async function scenario(db: Sql) {
  assert.equal(migrate(db), 0);
  assert.equal(db.get<{ user_version: number }>('PRAGMA user_version')?.user_version, SCHEMA_VERSION);
  const w = { txn: 't', at: '2026-12-02T09:00:00Z', uid: randomUUID };
  putRecord(db, w, 'branches', { id: 'main', name: 'Main' });
  putRecord(db, w, 'batches', { id: 'b1', productId: 'p', batch: 'B1', expiry: '2028-01-31' });
  putMovement(db, w, { productId: 'p', batchId: 'b1', branchId: 'main', qty: toMicro(5), type: 'Purchase', ref: 'G', user: 'x' });
  const ctx = { user: { id: 'u', name: 'U', role: BUILT_IN_ROLES[4]! }, branchId: 'main', till: 1, decimals: 0, today: '2026-12-02', now: '2026-12-02T10:00:00Z', uid: randomUUID };
  const { sale } = recordSale(db, ctx, { id: 's1', type: 'retail', payment: 'Cash', paid: 400 as Minor, lines: [{ productId: 'p', name: 'P', price: 200 as Minor, qty: toMicro(2) }] });
  assert.equal(sale['number'], 'R-MAI-01-000001');
  assert.equal(stockByBatch(db, 'p', 'main').get('b1'), toMicro(3));
  // a failed write rolls back on this adapter too
  const faulty: Sql = { ...db, run: (sql, ...p) => { if (/INSERT INTO outbox/.test(sql) && p[2] === 'sales') throw new Error('boom'); return db.run(sql, ...p); } };
  const before = pendingOps(db);
  assert.throws(() => recordSale(faulty, ctx, { id: 's2', type: 'retail', payment: 'Cash', paid: 200 as Minor, lines: [{ productId: 'p', name: 'P', price: 200 as Minor, qty: toMicro(1) }] }), /boom/);
  assert.equal(pendingOps(db), before);
  assert.equal(stockByBatch(db, 'p', 'main').get('b1'), toMicro(3));
  assert.throws(() => db.run('DELETE FROM stock_ledger'), /append-only/);
}

test('node:sqlite adapter', async () => scenario(openNodeSqlite()));
test('sqlite-wasm adapter (the one the app uses)', async () => { const { db, durable } = await openWasmSqlite(); assert.equal(durable, false); await scenario(db); });

test('a transaction inside a transaction is a savepoint: an inner failure undoes only the inner writes', async () => {
  const { openNodeSqlite } = await import('../src/data/node-sqlite.ts');
  const { transaction } = await import('../src/data/sql.ts');
  const db = openNodeSqlite();
  db.exec('CREATE TABLE t (x INTEGER)');
  transaction(db, () => {
    db.run('INSERT INTO t VALUES (1)');
    try { transaction(db, () => { db.run('INSERT INTO t VALUES (2)'); throw new Error('inner'); }); } catch { /* expected */ }
    transaction(db, () => { db.run('INSERT INTO t VALUES (3)'); });
  });
  assert.deepEqual(db.all<{ x: number }>('SELECT x FROM t ORDER BY x').map((r) => r.x), [1, 3]);
  assert.throws(() => transaction(db, () => { db.run('INSERT INTO t VALUES (4)'); transaction(db, () => db.run('INSERT INTO t VALUES (5)')); throw new Error('outer'); }));
  assert.equal(db.get<{ n: number }>('SELECT COUNT(*) n FROM t')!.n, 2);
});
