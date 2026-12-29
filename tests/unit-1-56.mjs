// 1.56: a client merged into another, home deliveries, the desk's report, branch requests and the low-stock text. Fictional data only.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { clientAliases, asKept, foldFigures, ownClient, duplicateClients, mergeDoubts, keptClient, linkChanged } from '../src/custmerge.ts';
import { windowSums } from '../src/balances.ts';
import { decide, isRefundOnly, KNOWN_TABLES } from '../worker/policy.ts';
import { deliveryOf, deliveryProblem, feeOwed, saleOwed, riderText, STATUS } from '../src/homedelivery.ts';
import { deskReport, minutesText } from '../src/deskreport.ts';
import { lowHere, linesToSend, stillAsked } from '../src/branchrequests.ts';
import { keeps } from '../src/historywindow.ts';
import { lowStockTexts, lowText, inDaytime } from '../worker/lowstock.ts';
import { NIGHTLY_DDL } from '../worker/nightly.ts';
import { stampFields, mergeFields } from '../src/fieldmerge.ts';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const A = { id: 'a', name: 'Sarah Nakato', phone: '0772 123 456' }, B = { id: 'b', name: 'Nakato Sarah', phone: '+256772123456', allergies: 'Penicillin', mergedInto: 'a' }, C = { id: 'c', name: 'Sara N', mergedInto: 'b' };

await ok('aliases follow the chain; a circle or a missing client counts as no merge', () => {
  assert.deepEqual([...clientAliases([A, B, C])], [['b', 'a'], ['c', 'a']]);
  assert.equal(clientAliases([{ id: 'x', mergedInto: 'y' }, { id: 'y', mergedInto: 'x' }]).size, 0);
  assert.equal(clientAliases([{ id: 'x', mergedInto: 'gone' }]).size, 0);
  assert.equal(clientAliases([A, { ...B, mergedInto: '' }]).size, 0, 'separated again');
});
await ok('both histories read as one client, and the debt adds up with a recent-history device too', () => {
  const alias = clientAliases([A, B]), sales = [{ id: 's1', customerId: 'a', total: 1000, paid: 0, date: '2026-12-02' }, { id: 's2', customerId: 'b', total: 500, paid: 100, date: '2026-12-03' }];
  const payments = [{ id: 'p1', kind: 'customer', partyId: 'b', amount: 50, date: '2026-12-04' }, { id: 'p2', kind: 'supplier', partyId: 'b', amount: 9, date: '2026-12-04' }];
  assert.deepEqual(asKept('sales', sales, alias).map((s) => s.customerId), ['a', 'a']); assert.equal(sales[1].customerId, 'b', 'what is stored is unchanged');
  const kept = asKept('payments', payments, alias); assert.deepEqual(kept.map((p) => p.partyId), ['a', 'b'], 'a supplier is not a client');
  assert.equal(asKept('sales', sales, new Map()), sales, 'nobody merged: the very same list');
  const win = foldFigures({ a: 2000, b: 300 }, alias); assert.deepEqual(win, { a: 2300 });
  assert.equal(windowSums({ sales: asKept('sales', sales, alias), payments: kept, _window: { W: '2026-12-01', customer: win } }).customer.get('a'), 2300 + 1000 + 400 - 50);
});
await ok('a refund of a merged client\'s sale keeps its own id, so the cloud still accepts it', () => {
  const stored = { id: 's2', customerId: 'b', total: 500 }, seen = { ...asKept('sales', [stored], clientAliases([A, B]))[0], status: 'refunded' };
  assert.ok(!isRefundOnly(stored, seen)); assert.ok(isRefundOnly(stored, ownClient('sales', stored, seen, [A, B])));
  assert.equal(ownClient('sales', stored, { ...stored, customerId: 'z' }, [A, B]).customerId, 'z', 'a real change of client is kept');
});
await ok('found by phone however it is written, or by name; doubts are said', () => {
  const g = duplicateClients([A, { ...B, mergedInto: undefined }, { id: 'd', name: 'Okello', phone: '0700' }, { id: 'walk-in', name: 'Sarah Nakato' }]);
  assert.deepEqual(g.map((x) => [x.why, x.items.length]), [['phone', 2]]);
  assert.deepEqual(mergeDoubts([A, B]), []); assert.equal(mergeDoubts([A, { ...B, name: 'Peter', dob: '1990-01-01' }]).length, 1);
  const k = keptClient({ ...A, allergies: 'Sulfa' }, [{ ...B, offers: 'Does not want them', email: 'x@y.z' }]);
  assert.equal(k.allergies, 'Sulfa\nPenicillin'); assert.equal(k.offers, 'Does not want them'); assert.equal(k.email, 'x@y.z'); assert.equal(k.name, A.name);
});
await ok('the cloud: only who may approve joins or separates clients; an older app\'s save changes nothing', async () => {
  const can = (...p) => (x) => p.includes(x), ch = (rec) => ({ t: 'customers', id: 'b', rec }), un = { ...B, mergedInto: undefined };
  delete un.mergedInto;
  assert.equal((await decide(ch(B), un, 'cashier', can('customers'))).ok, false);
  assert.equal((await decide(ch(B), un, 'manager', can('customers', 'approve'))).ok, true);
  assert.equal((await decide(ch({ ...B, mergedInto: '' }), B, 'cashier', can('customers'))).ok, false);
  assert.equal((await decide(ch(un), B, 'cashier', can('customers'))).ok, true); assert.ok(!linkChanged(B, un));
  const prev = { ...un, updatedAt: '2026-12-01T00:00:00.000Z' }, linked = stampFields(prev, { ...prev, mergedInto: 'a' }, '2026-12-02T00:00:00.000Z'), older = stampFields(prev, { ...prev, address: 'Ntinda' }, '2026-12-03T00:00:00.000Z');
  const m = mergeFields(linked, linked.updatedAt, older, older.updatedAt); assert.equal(m.mergedInto, 'a'); assert.equal(m.address, 'Ntinda');
});
await ok('a home delivery: what is owed, who has the fee, what the rider is told', async () => {
  const r = deliveryOf({ id: 's', number: 'R-1', total: 9000, paid: 2000, customerId: 'a', items: [{ qty: 3 }] }, { name: 'Sarah', phone: '0772123456', address: 'Ntinda', fee: '3000' }, { id: 'h', user: { id: 'u', name: 'Dan' }, branchId: 'main', at: '2026-11-01T08:00:00.000Z' });
  assert.deepEqual([r.collect, feeOwed(r), saleOwed(r), r.status], [7000, 3000, 7000, STATUS.wait]);
  assert.match(riderText(r, 'Sample', (n) => 'UGX ' + n), /Collect: UGX 10000/);
  assert.equal(feeOwed({ ...r, feeTo: 'rider' }), 0); assert.equal(saleOwed({ ...r, collectedAt: 'x' }), 0); assert.equal(feeOwed({ ...r, status: STATUS.back }), 0);
  assert.equal(deliveryProblem({ address: '', phone: '1' }), 'Say where it is going'); assert.equal(deliveryProblem({ address: 'x', phone: '1', fee: '' }), '');
  assert.ok(keeps('homeDeliveries', r, '2026-12-01'), 'an open one stays on the device'); assert.ok(!keeps('homeDeliveries', { ...r, status: STATUS.done, feeTo: 'rider', collectedAt: 'x' }, '2026-12-01'));
  assert.ok(KNOWN_TABLES.has('homeDeliveries')); assert.equal((await decide({ t: 'homeDeliveries', id: 'h', rec: r }, null, 'x', (p) => p === 'inventory.view')).ok, false);
});
await ok('the desk\'s report: waits, not paid in time, not collected', () => {
  const at = Date.parse('2026-12-29T12:00:00.000Z'), t = (m) => new Date(at - m * 60000).toISOString();
  const tok = (id, status, o = {}) => ({ id, kind: 'desk', status, branchId: 'main', token: id.toUpperCase(), sentAt: t(300), expiresAt: t(180), total: 500, ...o });
  const sale = (id, sent, paid, o = {}) => ({ id: 's' + id, date: t(paid), total: 1000, cashier: 'Cate', branchId: 'main', desk: { id, token: id, sentAt: t(sent) }, ...o });
  const r = deskReport({ drafts: [tok('a', 'handed', { handedAt: t(35) }), tok('b', 'paid'), tok('c', 'waiting'), tok('d', 'waiting', { expiresAt: t(-60) })], sales: [sale('a', 60, 40), sale('b', 50, 46)] }, 'main', t(600), at);
  assert.deepEqual([r.paid, r.average, r.longest, r.slow, r.unpaid.map((x) => x.id), r.collect.map((x) => x.id), r.collectAverage], [2, 12, 20, 1, ['c'], ['b'], 5]);
  assert.equal(minutesText(75), '1 h 15 min'); assert.equal(minutesText(null), '—');
});
await ok('asking a branch: what is low here and they can spare; never more than they have; answered once', () => {
  const st = { 'x|p1': 2, 'y|p1': 30, 'x|p2': 0, 'y|p2': 5, 'x|p3': 50, 'y|p3': 90 }, stock = (b, id) => st[b + '|' + id] || 0;
  const list = [{ id: 'p1', name: 'One', reorder: 10 }, { id: 'p2', name: 'Two', reorder: 5 }, { id: 'p3', name: 'Three', reorder: 10 }];
  assert.deepEqual(lowHere(list, stock, 'x', 'y'), [{ productId: 'p1', name: 'One', qty: 18 }]);
  const t = { id: 't', status: 'Requested', items: [{ productId: 'p2', name: 'Two', qty: 9 }] };
  assert.equal(linesToSend(t, (id) => stock('y', id))[0].qty, 5);
  assert.ok(stillAsked({ transfers: [t] }, 't')); assert.ok(!stillAsked({ transfers: [{ ...t, status: 'In transit' }] }, 't')); assert.ok(keeps('transfers', { ...t, date: '2026-01-01' }, '2026-12-01'));
});

// the low-stock text, on a real SQLite database
const sql = new DatabaseSync(':memory:');
sql.exec(`CREATE TABLE tenants (id TEXT, name TEXT, status TEXT, secrets TEXT); CREATE TABLE records (tenant TEXT, k TEXT, t TEXT, id TEXT, rec TEXT, deleted INTEGER DEFAULT 0, seq INTEGER, PRIMARY KEY (tenant, k)); ${NIGHTLY_DDL}`);
const DB = { prepare(q) { const st = sql.prepare(q); let a = []; const run = (m) => { const o = {}; a.forEach((v, i) => { if (q.includes('?' + (i + 1))) o['?' + (i + 1)] = v; }); return st[m](o); }; return { bind(...x) { a = x; return this; }, all: async () => ({ results: run('all') }), first: async () => run('get') || null, run: async () => { run('run'); return {}; } }; } };
let seq = 0;
const rec = (t, id, r) => sql.prepare('INSERT OR REPLACE INTO records (tenant, k, t, id, rec, seq) VALUES (?, ?, ?, ?, ?, ?)').run('t1', t + '|' + id, t, id, JSON.stringify(r), ++seq);
const mv = (id, p, qty, b = 'main') => rec('movements', id, { productId: p, qty, branchId: b });
sql.prepare('INSERT INTO tenants VALUES (?, ?, NULL, NULL)').run('t1', 'Sample Pharmacy');
rec('settings', 'settings', { name: 'Sample Pharmacy', lowSms: { on: true, ids: ['p1', 'p2'], phones: '0772123456' } });
rec('branches', 'main', { name: 'Main' }); rec('branches', 'b2', { name: 'Ntinda' });
rec('products', 'p1', { name: 'Zedoxil', reorder: 10, branchReorder: { b2: 3 } }); rec('products', 'p2', { name: 'Bravocet', reorder: 0 }); rec('products', 'p3', { name: 'Not chosen', reorder: 99 });
mv('m1', 'p1', 40); mv('m2', 'p2', 5); mv('m3', 'p3', 1); mv('m4', 'p1', 8, 'b2');
const texts = []; let works = true;
const sms = async (t, phones, text) => { if (!works) return { sent: 0, error: 'network' }; texts.push([phones.join(), text]); return { sent: phones.length, error: '' }; };
const noon = new Date('2026-12-29T09:00:00.000Z'), look = (now = noon) => lowStockTexts({ DB }, { now, sms });
await ok('low-stock text: nothing while there is enough; one when it falls to the level; not twice', async () => {
  await look(); assert.equal(texts.length, 0);
  mv('m5', 'p1', -30); await look(); assert.deepEqual(texts.pop(), ['256772123456', 'Sample Pharmacy: running low. Zedoxil: 10 left (Main). RxPOS']);
  mv('m6', 'p1', -1); await look(); await look(); assert.equal(texts.length, 0);
});
await ok('…again after it was restocked; each branch by its own level; a failed text is tried again', async () => {
  mv('m7', 'p1', 50); await look(); mv('m8', 'p1', -55); works = false; await look(); assert.equal(texts.length, 0);
  works = true; await look(); assert.match(texts.pop()[1], /Zedoxil: 4 left \(Main\)/);
  mv('m9', 'p1', -5, 'b2'); mv('m10', 'p2', -5); await look(); assert.match(texts.pop()[1], /Zedoxil: 3 left \(Ntinda\); Bravocet: none left \(Main\)|Bravocet: none left \(Main\); Zedoxil: 3 left \(Ntinda\)/);
});
await ok('…not at night, not when switched off, and never longer than two SMS', async () => {
  assert.ok(!inDaytime(new Date('2026-12-29T19:00:00.000Z'))); assert.ok(inDaytime(new Date('2026-12-29T04:00:00.000Z')));
  mv('m11', 'p1', 90); await look(); mv('m12', 'p1', -90); await look(new Date('2026-12-29T22:00:00.000Z')); assert.equal(texts.length, 0);
  rec('settings', 'settings', { lowSms: { on: false, ids: ['p1'], phones: '0772123456' } }); await look(); assert.equal(texts.length, 0);
  assert.ok(lowText('Sample', Array.from({ length: 50 }, (_, i) => ({ name: 'A long medicine name ' + i, left: 1, branchId: 'x' })), () => 'Main').length <= 306);
});
console.log(`\n${passed} passed, 0 failed`);
