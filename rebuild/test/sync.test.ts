// The rebuild's sync client against the REAL cloud code, run locally (worker/test-harness.mjs: the live Worker on
// throw-away libSQL files). Fictional pharmacy and staff only. Matrix E21, A3, B15; brief §8 and §12.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import { listRecords, putMovement, putRecord, stockByBatch, pendingOps } from '../src/data/records.ts';
import { recordSale } from '../src/data/sale.ts';
import { syncNow, signIn, tillNumber, fetchTransport, type Transport } from '../src/sync/client.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const OWNER = 'local-owner-key-0123456789abcdef'; // the harness's own throw-away key
let proc: ChildProcess, dir: string, base: string, slug: string, tid: string;
const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const owner = async (p: string, body?: unknown) => (await fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OWNER }, body: body ? JSON.stringify(body) : null })).json() as Promise<Record<string, any>>;
const cloudRows = async (t: string, q = '') => ((await owner(`/tenants/${tid}/records?t=${t}&q=${encodeURIComponent(q)}`)).rows ?? []) as { rec: Record<string, any> }[];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'rxnext-cloud-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [new URL('./cloud-harness.mjs', import.meta.url).pathname, String(port), dir], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((res, rej) => { proc.stdout!.on('data', (d) => { if (String(d).includes('harness on')) res(); }); proc.on('exit', () => rej(new Error('harness exited'))); });
  const t = await owner('/tenants', { name: 'Rebuild Sample Pharmacy', admin: { name: 'Ada Admin', email: 'ada@test.rx', password: 'ada-pass-12345' } });
  tid = t.tenant.id; slug = t.tenant.slug;
  await owner(`/tenants/${tid}/users`, { user: { name: 'Cal Cashier', email: 'cal@test.rx', role: 'cashier', password: 'cal-pass-12345' } });
});
after(() => { proc?.kill(); rmSync(dir, { recursive: true, force: true }); });

/** A device: its own database, signed in, with a till number, synced once */
async function device(email: string, password: string, roleId: string, net?: Transport) {
  const db = openNodeSqlite();
  migrate(db);
  const t = net ?? fetchTransport(base);
  const s = await signIn(t, email, password, slug);
  const deviceId = 'dev-' + randomUUID();
  const till = await tillNumber(t, s.token, deviceId);
  const sync = () => syncNow(db, t, { token: s.token, deviceId, now: () => new Date().toISOString() });
  await sync();
  const ctx = { user: { id: s.user.id, name: s.user.name, role: BUILT_IN_ROLES.find((r) => r.id === roleId)! }, branchId: 'main', till, decimals: 0, today: new Date().toISOString().slice(0, 10), now: new Date().toISOString(), uid: randomUUID };
  return { db, sync, ctx, token: s.token, deviceId, till };
}
const w = () => ({ txn: randomUUID(), at: new Date().toISOString(), uid: randomUUID });

test('sign-in gives a token and a till number; the first sync downloads the pharmacy (its staff list)', async () => {
  const a = await device('ada@test.rx', 'ada-pass-12345', 'admin');
  assert.ok(a.till >= 1);
  const users = listRecords(a.db, 'users');
  assert.ok(users.some((u) => u['name'] === 'Cal Cashier'), 'staff downloaded');
  assert.ok(!users.some((u) => 'hash' in u || 'password' in u), 'no password hashes reach the device');
  await assert.rejects(signIn(fetchTransport(base), 'ada@test.rx', 'wrong-password', slug), /Wrong email or password/);
});

test('stock and a sale made offline reach the cloud together and another till sees them', async () => {
  const admin = await device('ada@test.rx', 'ada-pass-12345', 'admin');
  // the administrator adds a medicine and receives stock (synced)
  const x = w();
  putRecord(admin.db, x, 'products', { id: 'sync-para', name: 'Sync Paracetamol', price: 500 });
  putRecord(admin.db, x, 'batches', { id: 'sync-b1', productId: 'sync-para', batch: 'SB1', expiry: '2029-01-31', cost: 200 });
  putMovement(admin.db, x, { productId: 'sync-para', batchId: 'sync-b1', branchId: 'main', qty: toMicro(10), type: 'Purchase', ref: 'GRN-T1', user: 'Ada Admin' });
  assert.equal((await admin.sync()).state, 'ok');

  const till = await device('cal@test.rx', 'cal-pass-12345', 'cashier');
  assert.equal(stockByBatch(till.db, 'sync-para', 'main').get('sync-b1'), toMicro(10), 'the till downloaded the stock');
  // offline: the sale is stored on the device only
  const { sale } = recordSale(till.db, till.ctx, { id: randomUUID(), type: 'retail', payment: 'Cash', paid: 1500 as Minor, lines: [{ productId: 'sync-para', name: 'Sync Paracetamol', price: 500 as Minor, qty: toMicro(3) }] });
  assert.equal(pendingOps(till.db), 3); // sale, its one movement, the counter
  const r = await till.sync();
  assert.equal(r.state, 'ok');
  assert.equal(r.refused, 0, 'the cloud accepted every op from the cashier');
  assert.equal(pendingOps(till.db), 0);
  const cloudSale = await cloudRows('sales', String(sale['number']));
  assert.equal(cloudSale.length, 1);
  assert.equal(cloudSale[0]?.rec['total'], 1500);
  assert.equal((await cloudRows('movements', String(sale['number']))).length, 1);
  // the administrator's device pulls it: stock 7
  await admin.sync();
  assert.equal(stockByBatch(admin.db, 'sync-para', 'main').get('sync-b1'), toMicro(7));
});

test('a lost reply: the cloud applied the sale, the device resends, the sale and its movement exist once', async () => {
  let drop = true;
  const real = fetchTransport(base);
  const lossy: Transport = { async post(p, b, t) { const r = await real.post(p, b, t); if (p === '/api/sync' && drop && (b as { changes: unknown[] }).changes.length) { drop = false; throw new Error('connection reset'); } return r; } };
  const till = await device('cal@test.rx', 'cal-pass-12345', 'cashier', lossy);
  const { sale } = recordSale(till.db, till.ctx, { id: randomUUID(), type: 'retail', payment: 'Cash', paid: 500 as Minor, lines: [{ productId: 'sync-para', name: 'Sync Paracetamol', price: 500 as Minor, qty: toMicro(1) }] });
  const first = await till.sync();
  assert.equal(first.state, 'offline');
  assert.equal(pendingOps(till.db), 3, 'nothing is removed without a reply');
  const second = await till.sync();
  assert.equal(second.state, 'ok');
  assert.equal(second.state === 'ok' && second.dupes, 3, "the cloud recognised all 3 ops as repeats");
  assert.equal((await cloudRows('sales', String(sale['number']))).length, 1);
  assert.equal((await cloudRows('movements', String(sale['number']))).length, 1);
});

test('a change the cashier may not make is refused, kept for review, and the rest still syncs', async () => {
  const till = await device('cal@test.rx', 'cal-pass-12345', 'cashier');
  const x = w();
  putRecord(till.db, x, 'users', { id: 'u-fake', name: 'Made-up Admin', role: 'admin' });
  putRecord(till.db, w(), 'customers', { id: 'c-ok', name: 'Fictional Customer' });
  const r = await till.sync();
  assert.equal(r.state === 'ok' && r.refused, 1);
  assert.equal(pendingOps(till.db), 0);
  const kept = till.db.all<{ t: string; id: string }>('SELECT t, id FROM sync_rejected');
  assert.deepEqual(kept, [{ t: 'users', id: 'u-fake' }]);
  assert.equal((await cloudRows('customers', 'Fictional Customer')).length, 1);
  assert.equal((await cloudRows('users', 'Made-up Admin')).length, 0);
});

test('two tills sell the last units offline: both sales kept, stock goes negative everywhere, nothing lost', async () => {
  const admin = await device('ada@test.rx', 'ada-pass-12345', 'admin');
  const x = w();
  putRecord(admin.db, x, 'products', { id: 'last-one', name: 'Last One Syrup', price: 3000 });
  putRecord(admin.db, x, 'batches', { id: 'lo-b', productId: 'last-one', batch: 'LO1', expiry: '2029-01-31', cost: 1000 });
  putMovement(admin.db, x, { productId: 'last-one', batchId: 'lo-b', branchId: 'main', qty: toMicro(1), type: 'Purchase', ref: 'GRN-LO', user: 'Ada Admin' });
  await admin.sync();
  const a = await device('cal@test.rx', 'cal-pass-12345', 'cashier');
  const b = await device('cal@test.rx', 'cal-pass-12345', 'cashier');
  const line = { productId: 'last-one', name: 'Last One Syrup', price: 3000 as Minor, qty: toMicro(1) };
  const sa = recordSale(a.db, a.ctx, { id: randomUUID(), type: 'retail', payment: 'Cash', paid: 3000 as Minor, lines: [line] }).sale;
  const sb = recordSale(b.db, b.ctx, { id: randomUUID(), type: 'retail', payment: 'Cash', paid: 3000 as Minor, lines: [line] }).sale;
  assert.notEqual(sa['number'], sb['number'], 'each till numbers its own receipts');
  await a.sync(); await b.sync(); await a.sync(); await admin.sync();
  for (const d of [a, b, admin]) assert.equal(stockByBatch(d.db, 'last-one', 'main').get('lo-b'), toMicro(-1));
  assert.equal((await cloudRows('sales', 'Last One')).length + (await cloudRows('sales', String(sa['number']))).length + (await cloudRows('sales', String(sb['number']))).length >= 2, true);
});

test('an expired or forged token is reported as "sign in again" and keeps the outbox', async () => {
  const db = openNodeSqlite(); migrate(db);
  putRecord(db, w(), 'customers', { id: 'c-x', name: 'Kept' });
  const r = await syncNow(db, fetchTransport(base), { token: 'u.not-a-real-token', deviceId: 'd', now: () => new Date().toISOString() });
  assert.equal(r.state, 'expired');
  assert.equal(pendingOps(db), 1);
});

test('the cloud cannot be reached: offline, nothing lost', async () => {
  const db = openNodeSqlite(); migrate(db);
  putRecord(db, w(), 'customers', { id: 'c-y', name: 'Kept too' });
  const r = await syncNow(db, fetchTransport('http://127.0.0.1:1'), { token: 't', deviceId: 'd', now: () => new Date().toISOString() });
  assert.equal(r.state, 'offline');
  assert.equal(pendingOps(db), 1);
});
