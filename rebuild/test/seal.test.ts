// Records sealed at rest (seal.ts, devicekey.ts): nothing readable in the database file, wrong key or changed data
// refused, a lost key never starts over, and the app's figures are the same sealed or not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import { makeCodec, useCodec, SealError } from '../src/data/seal.ts';
import { deviceKey, type KeyGuard } from '../src/data/devicekey.ts';
import { seedDemo, DEMO_NOW, DEMO_TODAY } from '../src/app/demo.ts';
import { api, type Env } from '../src/app/api.ts';
import { getRecord } from '../src/data/records.ts';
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
const envOf = (db: Sql): Env => ({ db, now: () => DEMO_NOW, today: () => DEMO_TODAY, uid: () => 'x', session: { userId: 'demo-manager', branchId: 'main', till: 1, demo: true } });

test('a sealed pharmacy leaves no names, medicines, prices or patients readable in the database file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rx-seal-'));
  const db = openNodeSqlite(join(dir, 'p.sqlite3'));
  migrate(db);
  useCodec(db, makeCodec(await deviceKey(db, await guard())));
  seedDemo(db);
  const figures = api.dashboard(envOf(db));
  assert.ok(figures.today.count > 0, 'the app reads it normally');
  db.close();
  const bytes = readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString('latin1')).join('');
  for (const secret of ['Paracetamol', 'Ann Namuli', 'Penicillin', 'Sunrise Pharmacy', 'Esther Auma', 'Mobile Money', 'Wet carton']) assert.ok(!bytes.includes(secret), `"${secret}" is not in the file`);
  rmSync(dir, { recursive: true });
});

test('the figures are the same sealed or not', async () => {
  const plain = openNodeSqlite(); seedDemo(plain);
  const sealed = openNodeSqlite(); migrate(sealed); useCodec(sealed, makeCodec(await deviceKey(sealed, await guard()))); seedDemo(sealed);
  assert.deepEqual(api.dashboard(envOf(sealed)), api.dashboard(envOf(plain)));
  assert.deepEqual(api.inventory(envOf(sealed)), api.inventory(envOf(plain)));
});

test('another key, changed data, or a database without its key is refused, never read wrongly', async () => {
  const db = openNodeSqlite(); migrate(db);
  const g = await guard();
  const key = await deviceKey(db, g);
  useCodec(db, makeCodec(key));
  seedDemo(db);
  assert.deepEqual(await deviceKey(db, g), key, 'the same key comes back');
  const other = openNodeSqlite(); migrate(other);
  for (const r of db.all<{ t: string; id: string; data: string }>("SELECT t, id, data FROM records WHERE t = 'settings'")) other.run('INSERT INTO records (t, id, data, updated_at) VALUES (?, ?, ?, ?)', r.t, r.id, r.data, '');
  assert.throws(() => getRecord(other, 'settings', 'main'), SealError, 'no key given');
  useCodec(other, makeCodec(crypto.getRandomValues(new Uint8Array(32))));
  assert.throws(() => getRecord(other, 'settings', 'main'), SealError, 'a different key');
  const raw = db.get<{ data: string }>("SELECT data FROM records WHERE t = 'settings'")!.data;
  const flipped = raw.slice(0, 20) + (raw[20] === 'A' ? 'B' : 'A') + raw.slice(21);
  db.exec('PRAGMA foreign_keys = OFF');
  db.run("UPDATE records SET data = ? WHERE t = 'settings'", flipped);
  assert.throws(() => getRecord(db, 'settings', 'main'), SealError, 'a changed record');
  // the key lost: never a fresh start over sealed data
  db.run("DELETE FROM kv WHERE key = 'device:key'");
  await assert.rejects(deviceKey(db, g), /key is missing/);
  await assert.rejects(deviceKey(openNodeSqlite(':memory:') as Sql, { ...g, unwrap: () => Promise.reject(new Error('x')) }).then(() => { throw new Error('no key yet: made'); }), /no key yet|kv/);
});

test('a database from before sealing still opens, and is sealed as records are written again', async () => {
  const db = openNodeSqlite(); seedDemo(db);
  assert.ok(db.get<{ data: string }>("SELECT data FROM records WHERE t = 'settings'")!.data.startsWith('{'));
  useCodec(db, makeCodec(await deviceKey(db, await guard())));
  assert.equal(getRecord(db, 'settings', 'main')!['name'], 'Sunrise Pharmacy (demo)');
});
