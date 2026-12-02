// Backups, restore and the migration rehearsal (matrix E9, E10; brief §10), on synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { seedDemo, DEMO_NOW, DEMO_TODAY } from '../src/app/demo.ts';
import { api, type Env } from '../src/app/api.ts';
import { BackupError, makeBackup, openBackup, restoreBackup, sealBackup, stockFromMovements, type BackupFile } from '../src/data/backup.ts';
import { listRecords, pendingOps } from '../src/data/records.ts';
import type { Sql } from '../src/data/sql.ts';

const envOf = (db: Sql): Env => ({ db, now: () => DEMO_NOW, today: () => DEMO_TODAY, uid: () => 'x', session: { userId: 'demo-manager', branchId: 'main', till: 1, demo: true } });
const ledger = (db: Sql) => db.all<{ k: string; q: number }>("SELECT product_id || '|' || IFNULL(batch_id, '') || '|' || branch_id AS k, SUM(qty_micro) AS q FROM stock_ledger GROUP BY k ORDER BY k");

test('a backup restored on an empty device is the same pharmacy: every record, every batch, every figure', () => {
  const a = openNodeSqlite();
  seedDemo(a);
  const file = JSON.parse(JSON.stringify(makeBackup(a, DEMO_NOW))) as BackupFile;
  assert.equal(file._rxpos?.pharmacy, 'Sunrise Pharmacy (demo)');
  const b = openNodeSqlite();
  const rep = restoreBackup(b, file);
  assert.equal(rep.records, a.get<{ n: number }>('SELECT COUNT(*) n FROM records')!.n);
  assert.deepEqual(rep.skipped, []);
  for (const t of Object.keys(file._rxpos!.counts)) assert.deepEqual(listRecords(b, t).sort((x, y) => x.id.localeCompare(y.id)), listRecords(a, t).sort((x, y) => x.id.localeCompare(y.id)), t);
  assert.deepEqual(ledger(b), ledger(a));
  assert.deepEqual(api.dashboard(envOf(b)), api.dashboard(envOf(a)));
  assert.equal(pendingOps(b), 0, 'a restore sends nothing to the cloud');
});

test('restore refuses a device that holds a pharmacy, a newer backup, and an incomplete one, storing nothing', () => {
  const a = openNodeSqlite();
  seedDemo(a);
  const file = makeBackup(a, DEMO_NOW);
  assert.throws(() => restoreBackup(a, file), /already holds a pharmacy/);
  const b = openNodeSqlite();
  assert.throws(() => restoreBackup(b, { ...file, _rxpos: { ...file._rxpos!, schema: 999 } }), /newer version/);
  const cut = { ...file, sales: (file['sales'] as unknown[]).slice(1) };
  assert.throws(() => restoreBackup(b, cut), BackupError);
  assert.equal(b.get<{ n: number }>('SELECT COUNT(*) n FROM records')!.n, 0, 'nothing kept from a failed restore');
  assert.equal(b.get<{ n: number }>('SELECT COUNT(*) n FROM stock_ledger')!.n, 0);
  assert.throws(() => restoreBackup(b, [] as unknown as BackupFile), /not an RxPOS backup/);
});

/** A live-app backup (src/pages/Settings.jsx: `{ ...db, settings }`), synthetic, about 51,000 records over 10 tables */
function liveBackup(): BackupFile {
  const P = 2000, SALES = 22000;
  const products = Array.from({ length: P }, (_, i) => ({ id: `p${i}`, name: `Medicine ${i}`, price: 100 + (i % 50) * 100, cost: 50 + (i % 50) * 40, updatedAt: '2026-11-01T00:00:00.000Z' }));
  const batches = products.map((p, i) => ({ id: `b${i}`, productId: p.id, batch: `L${i}`, expiry: `2027-${String(1 + (i % 12)).padStart(2, '0')}-28` }));
  const movements: Record<string, unknown>[] = products.map((p, i) => ({ id: `m-in-${i}`, productId: p.id, batchId: `b${i}`, branchId: 'main', qty: 500, type: 'Purchase', ref: 'GRN-1', date: '2026-10-01T08:00:00.000Z' }));
  const sales = Array.from({ length: SALES }, (_, i) => {
    const p = i % P, q = 1 + (i % 3) + (i % 7 === 0 ? 0.5 : 0);
    movements.push({ id: `m-s-${i}`, productId: `p${p}`, batchId: `b${p}`, branchId: 'main', qty: -q, type: 'Sale', ref: `R-MAI-01-${i}`, date: '2026-11-15T10:00:00.000Z' });
    return { id: `s${i}`, number: `R-MAI-01-${String(i).padStart(6, '0')}`, date: '2026-11-15T10:00:00.000Z', branchId: 'main', items: [{ id: `p${p}`, name: `Medicine ${p}`, price: products[p]!.price, qty: q }], total: products[p]!.price * q, paid: products[p]!.price * q, payment: 'Cash', ...(i % 50 === 0 ? { insurance: { insurerId: 'ins1', share: 100 } } : {}) };
  });
  return {
    settings: { name: 'Fictional Live Pharmacy', currency: 'UGX', decimals: 0, taxRate: 0 },
    branches: [{ id: 'main', name: 'Main', code: 'MAI' }], users: [{ id: 'demo-manager', name: 'Test Manager', role: 'manager' }],
    products, batches, movements, sales,
    // tables the new app does not show yet: they must come through untouched
    insurers: [{ id: 'ins1', name: 'Fictional Health Cover' }], claims: Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, insurerId: 'ins1', saleId: `s${i * 50}`, amount: 100, status: 'submitted' })),
    prescriptions: [{ id: 'rx1', customerId: 'cu1', items: [], date: '2025-02-01' }, { id: '', bad: true }, { id: 'rx1', dup: true }],
    customers: [{ id: 'cu1', name: 'Fictional Client' }],
  };
}

test('migration rehearsal: a live-app backup of about 51,000 records comes through whole, stock to the micro-unit', () => {
  const file = liveBackup();
  const db = openNodeSqlite();
  const t = Date.now();
  const rep = restoreBackup(db, JSON.parse(JSON.stringify(file)) as BackupFile);
  const ms = Date.now() - t;
  assert.ok(rep.records > 50000, `${rep.records} records`);
  assert.equal(rep.tables['claims'], 300, 'insurance claims are kept');
  assert.equal(rep.tables['insurers'], 1);
  assert.equal(rep.tables['prescriptions'], 1);
  assert.deepEqual(rep.skipped, [{ t: 'prescriptions', why: 'without an id, or the same id twice', n: 2 }], 'bad rows are named, not hidden');
  const want = stockFromMovements(file);
  const got = new Map(ledger(db).map((r) => [r.k, r.q]));
  assert.equal(got.size, want.size);
  for (const [k, q] of want) assert.equal(got.get(k), q, k);
  // the new app reads it
  const env: Env = { ...envOf(db) };
  const inv = api.inventory(env);
  assert.equal(inv.length, 2000);
  let sold7 = 0;
  for (let i = 7; i < 22000; i += 2000) sold7 += 1 + (i % 3) + (i % 7 === 0 ? 0.5 : 0);
  assert.equal(inv.find((p) => p.id === 'p7')!.stock, 500 - sold7);
  assert.equal(listRecords(db, 'sales').filter((s) => s['insurance']).length, 440, 'insured sales keep their insurance');
  console.log(`# migration rehearsal: ${rep.records} records, ${rep.movements} movements in ${ms} ms`);
});

test('a sealed backup opens only with its passphrase; a plain live-app backup opens as it is', async () => {
  const a = openNodeSqlite();
  seedDemo(a);
  const file = makeBackup(a, DEMO_NOW);
  await assert.rejects(sealBackup(file, 'short'), /at least 10/);
  const sealed = await sealBackup(file, 'correct horse battery');
  const text = JSON.stringify(sealed);
  assert.ok(!text.includes('Paracetamol') && !text.includes('Ann Namuli'), 'nothing readable in the sealed file');
  await assert.rejects(openBackup(text, 'wrong passphrase!'), /Wrong passphrase/);
  await assert.rejects(openBackup(text), /sealed/);
  assert.deepEqual(await openBackup(text, 'correct horse battery'), JSON.parse(JSON.stringify(file)));
  assert.equal((await openBackup(JSON.stringify(liveBackup())))['settings']!['name' as never], 'Fictional Live Pharmacy');
  await assert.rejects(openBackup('not json'), /not an RxPOS backup/);
});
