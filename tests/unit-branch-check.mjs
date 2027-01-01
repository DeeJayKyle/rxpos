// 1.60 (worker/branchcheck.ts): a change is judged by who made it, not by who was signed in when it was sent; an action is
// taken or refused whole; the device goes back to the cloud's copy. The real cloud code on a throw-away local database.
//   node tests/unit-branch-check.mjs
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import { createClient } from '@libsql/client';
import worker from '../worker/index.ts';
import { d1FromLibsql } from '../worker/libsql-d1.ts';
import { build } from 'esbuild';

crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500) : ''}`); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-branch-'));
const env = { DB: d1FromLibsql(createClient({ url: 'file:' + path.join(dir, 'd1.db').replace(/\\/g, '/') })), SYNC_KEY: 'test-main-sync-key-0123456789abcdef', TOKEN_SECRET: 'test-token-secret-'.padEnd(40, 'x'), OWNER_KEY: 'test-owner-key-0123456789abcdef', ASSETS: { fetch: () => new Response('{}') } };
const call = async (p, body, token) => { const r = await worker.fetch(new Request('http://local' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), 'X-Owner-Approved': 'yes' }, body: JSON.stringify(body) }), env, { waitUntil() {} }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const made = await call('/api/owner/tenants', { name: 'Two Shops', slug: 'two-shops', branches: [{ name: 'North' }], admin: { name: 'Ada', email: 'ada@two.test', password: 'made-up-pass-1' } }, env.OWNER_KEY);
const T = made.tenant.id;
const rows = async (t) => (await env.DB.prepare('SELECT id, rec, deleted FROM records WHERE tenant = ?1 AND t = ?2').bind(T, t).all()).results.filter((r) => !r.deleted).map((r) => ({ ...JSON.parse(r.rec), id: r.id }));
const north = (await rows('branches')).find((b) => b.id !== 'main').id;
const own = (list) => call(`/api/owner/tenants/${T}/records`, { records: list }, env.OWNER_KEY);
await own([{ t: 'roles', id: 'all', rec: { name: 'Everything', perms: ['pos.sell', 'pos.refund', 'sales.edit', 'sales.view', 'purchases', 'stock.count', 'shifts', 'inventory', 'inventory.adjust', 'pos.pay', 'sales', 'stock', 'refund', 'approve'] } }]);
const person = async (name, branchIds) => (await call(`/api/owner/tenants/${T}/users`, { user: { name, email: `${name}@two.test`, role: 'manager', branchIds, password: 'made-up-pass-1' } }, env.OWNER_KEY)).user?.id || (await rows('users')).find((u) => u.name === name).id;
const sara = await person('sara', ['main']), john = await person('john', [north]), free = await person('free', []);
for (const [id, b] of [[sara, ['main']], [john, [north]]]) { const u = (await rows('users')).find((x) => x.id === id); if (JSON.stringify(u.branchIds) !== JSON.stringify(b)) await env.DB.prepare("UPDATE records SET rec = json_set(rec, '$.branchIds', json(?3)) WHERE tenant = ?1 AND k = ?2").bind(T, 'users|' + id, JSON.stringify(b)).run(); }
await env.DB.prepare("UPDATE records SET at = ?2 WHERE tenant = ?1 AND t = 'users'").bind(T, iso(-864e5)).run();
const pass1 = async (n) => (await call('/api/login', { email: `${n}@two.test`, password: 'made-up-pass-1', tenant: 'two-shops' })).token;
const S = await pass1('sara'), J = await pass1('john'), F = await pass1('free');
let n = 0;
const sale = (id, branchId, more = {}) => ({ t: 'sales', id, at: iso(), rec: { id, number: id.toUpperCase(), date: iso(), branchId, items: [{ id: 'p1', name: 'Pretendol', qty: 1, price: 1000, total: 1000 }], subtotal: 1000, total: 1000, paid: 1000, method: 'Cash', cashier: 'x', status: 'completed', ...more } });
const move = (id, branchId, qty, type, ref) => ({ t: 'movements', id, at: iso(), rec: { id, productId: 'p1', branchId, qty, type, ref, date: iso() } });
const push = (token, list, who) => { const g = 'g' + ++n; return call('/api/sync', { deviceId: 'dev-b', since: 0, v: 2, changes: list.map((c) => ({ ...c, op: 'op' + ++n, ...(who === undefined ? {} : { by: who, g }) })) }, token); };
const found = async () => (await rows('anomalies')).filter((a) => a.kind === 'branch');
await own([{ t: 'products', id: 'p1', rec: { name: 'Pretendol', price: 1000 } }]);

let r = await push(J, [sale('s1', 'main'), move('m1', 'main', -1, 'Sale', 'S1')], sara);
check('a sale made offline by someone who works there is kept when another person sends it', r.status === 200 && r.refused === 0 && (await rows('sales')).length === 1 && !(await found()).length, r);
r = await push(J, [sale('s2', 'main'), move('m2', 'main', -1, 'Sale', 'S2')], john);
check('a new sale at a branch that isn\'t theirs is kept, with its stock, and marked once', r.refused === 0 && (await rows('movements')).length === 2 && (await found()).length === 1 && /kept/.test((await found())[0].detail), [r, await found()]);
r = await push(J, [{ ...sale('s1', 'main', { status: 'refunded', refundedAt: iso() }), at: iso(1) }, move('m3', 'main', 1, 'Refund', 'S1'), { t: 'audit', id: 'a1', at: iso(), rec: { action: 'refund' } }], john);
check('a refund at a branch they don\'t work at is refused whole: sale, stock and audit line', r.refused === 3 && (await rows('sales')).find((x) => x.id === 's1').status === 'completed' && !(await rows('movements')).some((m) => m.id === 'm3') && !(await rows('audit')).some((a) => a.id === 'a1'), r);
check('…the reply says why and brings the cloud\'s copy', /^branch:/.test(r.refusedWhy?.['sales|s1']) && r.putBack?.length === 1 && r.putBack[0].rec.status === 'completed', [r.refusedWhy, r.putBack]);
r = await push(S, [{ ...sale('s2', 'main', { status: 'refunded', refundedAt: iso() }), at: iso(2) }, move('m4', 'main', 1, 'Refund', 'S2')], sara);
check('someone who works there refunds as before', r.refused === 0 && (await rows('sales')).find((x) => x.id === 's2').status === 'refunded', r);
r = await push(F, [move('m5', north, 5, 'Adjustment', 'x')], free);
check('nobody ticked under Works at: any branch', !r.refusedWhy, r);
r = await push(J, [move('m6', 'main', 9, 'Adjustment', 'x')], john);
check('stock changed by hand at another branch is refused', r.refusedWhy?.['movements|m6'] && !(await rows('movements')).some((m) => m.id === 'm6') && r.putBack.length === 0, r);
r = await push(J, [{ ...sale('s1', north), at: iso(3) }], john);
check('a sale can\'t be moved to their own branch to get round it', r.refused === 1 && (await rows('sales')).find((x) => x.id === 's1').branchId === 'main', r);
r = await push(J, [{ ...sale('s1', 'main', { note: 'old app' }), at: iso(4) }]);
check('an app that doesn\'t say who made it is never refused for the branch, only marked', !r.refusedWhy && (await found()).some((a) => a.saleId === 's1' && /was signed in/.test(a.detail)), [r, await found()]);
const marks = (await found()).length;
r = await push(J, [move('m7', 'main', 3, 'Adjustment', 'x')], '');
check('work of the whole pharmacy is not checked', !r.refusedWhy && (await found()).length === marks, r);
await env.DB.prepare("UPDATE records SET at = ?3 WHERE tenant = ?1 AND k = ?2").bind(T, 'users|' + john, iso(60e3)).run();
r = await push(J, [move('m8', 'main', 2, 'Adjustment', 'x')], john);
check('done before their branches changed: kept and not refused', !r.refusedWhy && r.refused === 0, r);
await env.DB.prepare("UPDATE records SET at = ?3 WHERE tenant = ?1 AND k = ?2").bind(T, 'users|' + john, iso(-864e5)).run();
// a sale refunded before it was ever sent: the sale goes with the refund, its first stock line alone
r = await call('/api/sync', { deviceId: 'dev-b', since: 0, v: 2, changes: [{ ...move('m9', 'main', -1, 'Sale', 'S9'), op: 'z1', by: john, g: 'zz1' }, { ...sale('s9', 'main', { status: 'refunded', refundedAt: iso() }), op: 'z2', by: john, g: 'zz2' }, { ...move('m10', 'main', 1, 'Refund', 'S9'), op: 'z3', by: john, g: 'zz2' }] }, J);
check('a sale refunded before it was sent keeps both its stock lines', r.refused === 0 && ['m9', 'm10'].every((id) => r.status === 200 && id) && (await rows('movements')).filter((m) => ['m9', 'm10'].includes(m.id)).length === 2, r);

// ---- a closed day: the whole action too
const day = iso(-2 * 864e5).slice(0, 10) + 'T09:00:00.000Z'; // midday in Uganda
await own([{ ...sale('s20', north), rec: { ...sale('s20', north).rec, date: day } }, { t: 'dayCloses', id: 'dc1', rec: { branchId: north, day: day.slice(0, 10), date: day.slice(0, 10), status: 'closed', closedAt: iso(-864e5) } }]);
const edit = { ...sale('s20', north, { total: 400, paid: 400, date: day }), at: iso(5) };
r = await push(J, [edit, { t: 'audit', id: 'a2', at: iso(), rec: { action: 'edit' } }], john);
check('an edit of a closed day\'s sale is refused with its audit line, and its copy comes back', r.refusedWhy?.['sales|s20'] === 'closed' && r.refusedWhy['audit|a2'] === 'closed' && r.putBack.find((x) => x.id === 's20')?.rec.total === 1000, r);

// ---- the app's side
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = async (file) => { const b = await build({ entryPoints: [path.join(root, file)], bundle: true, format: 'esm', platform: 'node', write: false, loader: { '.js': 'jsx' }, jsx: 'automatic', external: ['electron'], logLevel: 'silent' }); const f = path.join(dir, path.basename(file) + '.mjs'); fs.writeFileSync(f, b.outputFiles[0].text); return import(pathToFileURL(f).href); };
globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { hash: '', hostname: 'localhost', search: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { toChanges } = await load('src/sync.ts');
const out = toChanges([{ key: 1, op: 'o', txn: 't1', t: 'sales', id: 's', at: iso(), by: 'u1' }, { key: 2, op: 'p', txn: 't0', t: 'sales', id: 'old', deleted: true, at: iso() }], { sales: [{ id: 's', updatedAt: iso() }] });
check('the app says who made a change and in which action', out[0].by === 'u1' && out[0].g === 't1', out);
check('…and says nothing of who for one queued before the update', !('by' in out[1]), out);
const { takeBack } = await load('src/store.tsx');
const mine = { products: [], sales: [{ id: 's', status: 'refunded', updatedAt: iso(9e5) }, { id: 'other', updatedAt: iso() }, { id: 'w', note: 'mine', updatedAt: iso() }], movements: [{ id: 'mv', qty: 1, updatedAt: iso() }], audit: [], _tomb: [{ t: 'sales', id: 'd', at: iso(9e5) }], settings: {} };
const after = takeBack(mine, ['sales|s', 'movements|mv', 'sales|w', 'sales|d'], [{ t: 'sales', id: 's', rec: { id: 's', status: 'completed' }, at: iso(-9e5) }, { t: 'sales', id: 'd', rec: { id: 'd' }, at: iso(-9e5) }, { t: 'sales', id: 'w', rec: { id: 'w' }, at: iso(-9e5) }], new Set(['sales|w']));
const got = (id) => after.sales.find((x) => x.id === id);
check('the device shows the sale as it was, though its own copy is newer', got('s')?.status === 'completed' && !after.movements.length, after);
check('…a removed record returns, one still to be sent stays', !!got('d') && got('w')?.note === 'mine' && !!got('other'), after);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
