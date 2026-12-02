// The engine (engine/core.ts) against the live app's own storage (src/storage.js, its memory back end, which has the
// same contract as its IndexedDB one): the same commits give the same loaded pharmacy, outbox, counts and refusals.
// Then what only the engine adds: everything sealed with the device key, and a failed commit leaves nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { makeCodec, useCodec } from '../src/data/seal.ts';
import { engine } from '../engine/core.ts';
// @ts-ignore the live app's module, imported read-only
import { storage, resetStorageForTests, diff } from '../../src/storage.js';

const sealed = () => { const db = openNodeSqlite(); useCodec(db, makeCodec(crypto.getRandomValues(new Uint8Array(32)))); return db; };
const strip = (x: unknown) => x === undefined ? null : JSON.parse(JSON.stringify(x, (k, v) => (k === 'at' && typeof v === 'string' && v.length === 24 ? '<at>' : v)));
const sortTables = (l: any) => l && { ...l, tables: Object.fromEntries(Object.entries(l.tables).sort().map(([t, rs]: [string, any]) => [t, [...rs].sort((a, b) => String(a.id).localeCompare(String(b.id)))])) };

test('the same commits give the same results as the live storage', async () => {
  resetStorageForTests();
  const live = storage();
  assert.equal(live.kind, 'memory');
  const eng = engine(sealed());
  const both = async (f: (s: any) => unknown) => { const a = await f(live); const b = await f(eng); return [strip(a), strip(b)]; };
  const same = async (what: string, f: (s: any) => unknown) => { const [a, b] = await both(f); assert.deepEqual(b, a, what); };

  await same('nothing stored: load gives null', (s) => s.load());
  // a first pharmacy, as the store makes it (diff from nothing)
  const prev = {};
  const next = { products: [{ id: 'p1', name: 'Paracetamol 500mg', price: 100 }, { id: 'p2', name: 'Amoxicillin', price: 500 }], sales: [], settings: { name: 'Test Pharmacy', updatedAt: '2026-12-02T10:00:00.000Z' }, _tomb: [] };
  const c1 = diff(prev, next, { tables: ['products', 'sales'], local: true, txn: 't1' });
  await same('commit 1', (s) => s.commit({ ...c1, version: 2 }));
  await same('load after commit 1', async (s) => sortTables(await s.load()));
  // a sale with its movement, an edit, a deletion with a tombstone, device kv
  const next2 = { ...next, products: [{ ...next.products[0], price: 120 }], sales: [{ id: 's1', total: 360 }], movements: [{ id: 'm1', productId: 'p1', qty: -3 }], _tomb: [{ t: 'products', id: 'p2', at: '2026-12-02T10:05:00.000Z' }] };
  const c2 = diff(next, next2, { tables: ['products', 'sales', 'movements'], local: true, txn: 't2' });
  await same('commit 2', (s) => s.commit({ ...c2, kv: { 'device-name': 'Till 1', gone: undefined } }));
  await same('load after commit 2', async (s) => sortTables(await s.load()));
  await same('count', (s) => s.count());
  await same('record count', (s) => s.recordCount());
  const [ob, obEngine] = await both((s) => s.outbox());
  assert.deepEqual(obEngine, ob, 'the same outbox, in the same order, with the same keys');
  assert.deepEqual((ob as any[]).map((e) => [e.t, e.id, !!e.deleted, e.txn]), [['products', 'p1', false, 't1'], ['products', 'p2', false, 't1'], ['settings', 'settings', false, 't1'], ['products', 'p1', false, 't2'], ['products', 'p2', true, 't2'], ['sales', 's1', false, 't2'], ['movements', 'm1', false, 't2']]);
  // the cloud accepts the first three and refuses one
  const keysOf = async (s: any) => (await s.outbox()).map((e: any) => e.key);
  for (const s of [live, eng]) { const k = await keysOf(s); await s.ack(k.slice(0, 3)); const left = await s.outbox(); await s.reject([left[0]], 'not allowed'); }
  await same('outbox after ack and reject', async (s) => (await s.outbox()).map((e: any) => [e.t, e.id]));
  await same('refused kept for review', async (s) => (await s.rejected()).map((e: any) => [e.t, e.id, e.reason]));
  await same('clear refused', async (s) => { await s.clearRejected(); return s.rejected(); });
  // switching pharmacy: reset replaces every record and clears the outbox
  await same('reset', (s) => s.commit({ puts: [{ t: 'products', rec: { id: 'x1', name: 'Other' } }], dels: [], ops: [], reset: true, clearOutbox: true }));
  await same('load after reset', async (s) => sortTables(await s.load()));
  await same('count after reset', (s) => s.count());
});

test('every value is sealed; a failed commit stores nothing', () => {
  const db = sealed();
  const e = engine(db);
  e.commit({ puts: [{ t: 'customers', rec: { id: 'c1', name: 'Secret Patient', allergies: 'penicillin' } }], ops: [{ op: 'o1', txn: 't', t: 'customers', id: 'c1', at: 'x' }], settings: { name: 'Hidden Pharmacy' }, version: 2 });
  const raw = JSON.stringify([db.all('SELECT * FROM live_records'), db.all('SELECT * FROM live_kv'), db.all('SELECT * FROM live_outbox')]);
  // contents sealed; table names and record ids are not (the live app's IndexedDB keys show table names too)
  for (const word of ['Secret', 'penicillin', 'Hidden', 'Pharmacy']) assert.ok(!raw.includes(word), `"${word}" is not stored in the clear`);
  const bad = { id: 'c2', toJSON() { throw new Error('disk full'); } } as never;
  assert.throws(() => e.commit({ puts: [{ t: 'customers', rec: { id: 'c3', name: 'First' } }, { t: 'customers', rec: bad }], ops: [{ op: 'o2', txn: 't2', t: 'customers', id: 'c3', at: 'x' }] }), /disk full/);
  assert.equal(e.recordCount(), 1, 'the half-made commit was rolled back');
  assert.equal(e.count(), 1);
});
