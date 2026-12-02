// Connecting a device to its pharmacy, signing in online and offline, and syncing with the kept pass
// (src/app/cloud.ts), against the REAL cloud code run locally on throw-away files (test/cloud-harness.mjs).
// Fictional pharmacies and staff only. Matrix E1, E2, E21.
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
import { makeCodec, useCodec } from '../src/data/seal.ts';
import { listRecords, pendingOps, putRecord } from '../src/data/records.ts';
import { fetchTransport, type Transport } from '../src/sync/client.ts';
import { connect, linkOf, previewCloud, signInPerson, syncStateOf, syncWith, CloudRefused } from '../src/app/cloud.ts';
import { UnlockError } from '../src/data/unlock.ts';

const OWNER = 'local-owner-key-0123456789abcdef'; // the harness's own throw-away key
let proc: ChildProcess, dir: string, base: string;
const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
const owner = async (p: string, body?: unknown) => (await fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OWNER }, body: body ? JSON.stringify(body) : null })).json() as Promise<Record<string, any>>;
const now = () => new Date().toISOString();
const offline: Transport = { post: () => fetchTransport('http://127.0.0.1:1').post('/api/login', {}) };
let slugA: string, slugB: string, tidA: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'rxnext-cloud-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, [new URL('./cloud-harness.mjs', import.meta.url).pathname, String(port), dir], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((res, rej) => { proc.stdout!.on('data', (d) => { if (String(d).includes('harness on')) res(); }); proc.on('exit', () => rej(new Error('harness exited'))); });
  const a = await owner('/tenants', { name: 'Connect Test Pharmacy', admin: { name: 'Ida Admin', email: 'ida@connect.rx', password: 'ida-pass-12345' } });
  tidA = a.tenant.id; slugA = a.tenant.slug;
  await owner(`/tenants/${tidA}/users`, { user: { name: 'Cleo Cashier', email: 'cleo@connect.rx', role: 'cashier', password: 'cleo-pass-12345' } });
  const b = await owner('/tenants', { name: 'Other Test Pharmacy', admin: { name: 'Oto Admin', email: 'oto@other.rx', password: 'oto-pass-12345' } });
  slugB = b.tenant.slug;
});
after(() => { proc?.kill(); rmSync(dir, { recursive: true, force: true }); });

const newDevice = () => { const db = openNodeSqlite(); migrate(db); useCodec(db, makeCodec(crypto.getRandomValues(new Uint8Array(32)))); return db; };

test('the preview connects only to a test cloud on this computer', () => {
  for (const bad of ['https://api.rxposug.com', 'http://api.rxposug.com', 'https://localhost:8792', 'http://localhost.evil.example', 'http://127.0.0.1.example.com', 'http://10.0.0.5:8792', 'file:///x'])
    assert.throws(() => previewCloud(bad), CloudRefused, bad);
  assert.equal(previewCloud(' http://127.0.0.1:8792/ '), 'http://127.0.0.1:8792');
  assert.equal(previewCloud('http://localhost:8792'), 'http://localhost:8792');
});

test('connect: signs in, gets a till, downloads the staff; the pass is kept sealed; a sale then syncs', async () => {
  const db = newDevice();
  const net = fetchTransport(base);
  const { userId, outcome } = await connect(db, net, { url: base, tenant: slugA, email: 'ida@connect.rx', password: 'ida-pass-12345', deviceId: 'dev-' + randomUUID(), now });
  assert.equal(outcome.state, 'ok');
  const link = linkOf(db)!;
  assert.equal(link.tenant, tidA);
  assert.equal(link.pharmacy, 'Connect Test Pharmacy');
  assert.ok(link.till >= 1);
  assert.ok(listRecords(db, 'users').some((u) => u.id === userId && u['name'] === 'Ida Admin'));
  assert.ok(listRecords(db, 'users').some((u) => u['email'] === 'cleo@connect.rx'), 'the staff list came down with emails');
  const raw = db.get<{ value: string }>("SELECT value FROM kv WHERE key = 'cloud:token'")!.value;
  assert.ok(raw.startsWith('"e1:'), 'the pass is kept sealed with the device key, not in the clear');
  putRecord(db, { txn: randomUUID(), at: now(), uid: randomUUID }, 'customers', { id: 'c-connect', name: 'Connect Customer' });
  const r = await syncWith(db, net, now);
  assert.equal(r.state === 'ok' && r.sent, 1);
  assert.equal(pendingOps(db), 0);
  assert.equal(syncStateOf(db).state, 'ok');
  const rows = (await owner(`/tenants/${tidA}/records?t=customers&q=Connect`)).rows as unknown[];
  assert.equal(rows.length, 1, 'the customer reached the cloud');
});

test('sign-in on a connected device: online, then offline by the device rules; a wrong password online is final', async () => {
  const db = newDevice();
  const net = fetchTransport(base);
  await connect(db, net, { url: base, tenant: slugA, email: 'ida@connect.rx', password: 'ida-pass-12345', deviceId: 'dev-' + randomUUID(), now });
  const t = Date.now();
  // Cleo signs in with the internet once: the device then knows her for 30 days
  const on = await signInPerson(db, net, 'Cleo@connect.rx', 'cleo-pass-12345', t);
  assert.equal(on.online, true);
  await assert.rejects(signInPerson(db, net, 'cleo@connect.rx', 'not-her-password', t), (e: Error) => !(e instanceof UnlockError) && /Wrong email or password/.test(e.message));
  // no internet
  const off = await signInPerson(db, offline, 'cleo@connect.rx', 'cleo-pass-12345', t + 1000);
  assert.deepEqual(off, { userId: on.userId, online: false });
  await assert.rejects(signInPerson(db, offline, 'cleo@connect.rx', 'wrong-again', t), (e: UnlockError) => e.reason === 'wrong');
  await assert.rejects(signInPerson(db, offline, 'nobody@connect.rx', 'whatever-123', t), (e: UnlockError) => e.reason === 'not-on-this-device');
  await assert.rejects(signInPerson(db, offline, 'cleo@connect.rx', 'cleo-pass-12345', t + 31 * 864e5), (e: UnlockError) => e.reason === 'expired');
  // syncing without the internet: offline, nothing lost
  putRecord(db, { txn: randomUUID(), at: now(), uid: randomUUID }, 'customers', { id: 'c-off', name: 'Offline Customer' });
  const r = await syncWith(db, offline, now);
  assert.equal(r.state, 'offline');
  assert.equal(pendingOps(db), 1);
  assert.equal(syncStateOf(db).state, 'offline');
  assert.ok(syncStateOf(db).at, 'the last good sync time is kept');
});

test('a device belongs to one pharmacy; an account from another pharmacy cannot sign in on it', async () => {
  const db = newDevice();
  const net = fetchTransport(base);
  await connect(db, net, { url: base, tenant: slugA, email: 'ida@connect.rx', password: 'ida-pass-12345', deviceId: 'dev-' + randomUUID(), now });
  await assert.rejects(connect(db, net, { url: base, tenant: slugB, email: 'oto@other.rx', password: 'oto-pass-12345', deviceId: 'x', now }), CloudRefused);
  await assert.rejects(signInPerson(db, net, 'oto@other.rx', 'oto-pass-12345', Date.now()), /Wrong email or password|not in/);
  assert.equal(linkOf(db)!.tenant, tidA);
});

test('an expired pass: "sign in again", the pass is dropped, the outbox kept; signing in online syncs again', async () => {
  const db = newDevice();
  const net = fetchTransport(base);
  await connect(db, net, { url: base, tenant: slugA, email: 'ida@connect.rx', password: 'ida-pass-12345', deviceId: 'dev-' + randomUUID(), now });
  db.run("UPDATE kv SET value = 'u.forged' WHERE key = 'cloud:token'");
  putRecord(db, { txn: randomUUID(), at: now(), uid: randomUUID }, 'customers', { id: 'c-exp', name: 'Waiting Customer' });
  assert.equal((await syncWith(db, net, now)).state, 'expired');
  assert.equal(syncStateOf(db).state, 'expired');
  assert.equal(pendingOps(db), 1);
  assert.equal((await syncWith(db, net, now)).state, 'expired', 'no pass: still asks to sign in');
  await signInPerson(db, net, 'ida@connect.rx', 'ida-pass-12345', Date.now());
  assert.equal((await syncWith(db, net, now)).state, 'ok');
  assert.equal(pendingOps(db), 0);
});
