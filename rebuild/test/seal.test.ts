// The engine's pharmacy on the device is sealed with the device key (src/data/seal.ts, src/data/devicekey.ts): the
// database file holds no names, medicines, prices or patients in the clear; another key, changed data or a lost key
// is refused, never read wrongly and never started over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { makeCodec, useCodec, SealError } from '../src/data/seal.ts';
import { deviceKey, type KeyGuard } from '../src/data/devicekey.ts';
import { engine, migrateEngine } from '../engine/core.ts';
import type { Sql } from '../src/data/sql.ts';

/** A stand-in for the platform's key guard: an in-memory WebCrypto key */
async function guard(): Promise<KeyGuard> {
  const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return {
    name: 'test',
    async wrap(raw) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, raw)); return Buffer.from([...iv, ...ct]).toString('base64'); },
    async unwrap(w) { const b = Buffer.from(w, 'base64'); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, k, b.subarray(12))); },
  };
}
const SAMPLE = 'SELECT v AS data FROM live_records LIMIT 1'; // as engine/db.worker.ts asks
/** Open a device database as the data worker does: tables, then the key, then the engine */
async function openDevice(db: Sql, g: KeyGuard) {
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  migrateEngine(db);
  useCodec(db, makeCodec(await deviceKey(db, g, SAMPLE)));
  return engine(db);
}
const pharmacy = {
  puts: [
    { t: 'products', rec: { id: 'p1', name: 'Paracetamol 500mg', price: 1500 } },
    { t: 'clients', rec: { id: 'c1', name: 'Ann Namuli', phone: '0772123456', allergies: 'Penicillin' } },
    { t: 'sales', rec: { id: 's1', number: 'RSALE0042', total: 4500, payment: 'Mobile Money' } },
  ],
  dels: [], version: 2, settings: { name: 'Sunrise Pharmacy' }, tomb: [{ t: 'products', id: 'gone', at: '2026-12-02T10:00:00.000Z' }],
  ops: [{ op: 'u1', txn: 't1', t: 'clients', id: 'c1', rec: { id: 'c1', name: 'Ann Namuli' } }], kv: { 'sync-rejected': [{ t: 'sales', id: 'x', reason: 'Esther Auma' }] },
};

test('a sealed pharmacy leaves no names, medicines, prices or patients readable in the database file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rx-seal-'));
  const db = openNodeSqlite(join(dir, 'p.sqlite3'));
  const eng = await openDevice(db, await guard());
  eng.commit(pharmacy);
  assert.equal(eng.load()!.tables['clients']![0]!['name'], 'Ann Namuli', 'the app reads it normally');
  db.close();
  const bytes = readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString('latin1')).join('');
  for (const secret of ['Paracetamol', 'Ann Namuli', '0772123456', 'Penicillin', 'RSALE0042', 'Mobile Money', 'Sunrise Pharmacy', 'Esther Auma']) assert.ok(!bytes.includes(secret), `"${secret}" is not in the file`);
  rmSync(dir, { recursive: true });
});

test('the same key opens it again after a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rx-seal-'));
  const g = await guard();
  const a = openNodeSqlite(join(dir, 'p.sqlite3'));
  (await openDevice(a, g)).commit(pharmacy);
  a.close();
  const b = openNodeSqlite(join(dir, 'p.sqlite3'));
  const again = await openDevice(b, g);
  assert.equal(again.load()!.settings!['name'], 'Sunrise Pharmacy');
  assert.equal(again.outbox()[0]!.id, 'c1');
  b.close();
  rmSync(dir, { recursive: true });
});

test('another key, changed data, or a database without its key is refused, never read wrongly', async () => {
  const db = openNodeSqlite();
  const g = await guard();
  const eng = await openDevice(db, g);
  eng.commit(pharmacy);
  const key = await deviceKey(db, g, SAMPLE);
  assert.ok(eng.load(), 'it opens with its own key');
  // the rows copied to another database: no key, then a different key
  const other = openNodeSqlite(); migrateEngine(other);
  for (const r of db.all<{ t: string; id: string; v: string }>('SELECT t, id, v FROM live_records')) other.run('INSERT INTO live_records (t, id, v) VALUES (?, ?, ?)', r.t, r.id, r.v);
  for (const r of db.all<{ k: string; v: string }>('SELECT k, v FROM live_kv')) other.run('INSERT INTO live_kv (k, v) VALUES (?, ?)', r.k, r.v);
  assert.throws(() => engine(other).load(), SealError, 'no key given');
  useCodec(other, makeCodec(crypto.getRandomValues(new Uint8Array(32))));
  assert.throws(() => engine(other).load(), SealError, 'a different key');
  // a changed record
  const raw = db.get<{ v: string }>("SELECT v FROM live_records WHERE t = 'clients'")!.v;
  const flipped = raw.slice(0, 20) + (raw[20] === 'A' ? 'B' : 'A') + raw.slice(21);
  db.run("UPDATE live_records SET v = ? WHERE t = 'clients'", flipped);
  assert.throws(() => eng.load(), SealError, 'a changed record');
  assert.deepEqual(await deviceKey(db, g, SAMPLE), key, 'the same key comes back');
  // the key lost: never a fresh start over sealed data
  db.run("DELETE FROM kv WHERE key = 'device:key'");
  await assert.rejects(deviceKey(db, g, SAMPLE), /key is missing/);
  // the platform can no longer open the stored key: refused, nothing changed
  const fresh = openNodeSqlite(); await openDevice(fresh, g);
  await assert.rejects(deviceKey(fresh, { ...g, unwrap: () => Promise.reject(new Error('x')) }, SAMPLE), /cannot open its database/);
});
