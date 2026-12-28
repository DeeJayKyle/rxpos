// Cost prices and staff emails stay off cashiers' and dispensers' devices (2026-12 audit; worker/costs.ts), against the real
// cloud code running in this process on a throw-away local database, with synthetic data only.
//   node unit-costs.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import nodeCrypto from 'node:crypto';
import { createClient } from '@libsql/client';
import worker from '../worker/index.ts';
import { d1FromLibsql } from '../worker/libsql-d1.ts';
import { readView } from '../worker/policy.ts';
import { hideFields, fillCosts, keepBasket } from '../worker/costs.ts';
import { DEFAULT_ROLES, seesCosts } from '../src/access.ts';

crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' && !ok ? '  ' + String(x) : ''}`); };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-costs-'));
const env = {
  DB: d1FromLibsql(createClient({ url: 'file:' + path.join(dir, 'd1.db').replace(/\\/g, '/') })),
  SYNC_KEY: 'test-main-sync-key-0123456789abcdef', TOKEN_SECRET: 'test-token-secret-'.padEnd(40, 'x'), OWNER_KEY: 'test-owner-key-0123456789abcdef', BACKUP_KEY: 'test-backup-only-key-0123456789abcdef',
  ASSETS: { fetch: () => new Response('{}') },
};
const call = async (p, { method = 'POST', body, token, headers = {} } = {}) => {
  const r = await worker.fetch(new Request('http://local' + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
  return { status: r.status, j, headers: r.headers };
};
const OWN = env.OWNER_KEY;
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const rec = async (k) => { const r = await env.DB.prepare('SELECT rec FROM records WHERE k = ?1').bind(k).first('rec'); return r ? JSON.parse(r) : null; };

// ----- a synthetic pharmacy: an administrator, a manager and a cashier -----
await call('/api/health', { method: 'GET' });
await call('/api/owner/tenants', { token: OWN, body: { name: 'Costs Test Pharmacy', slug: 'costs-test', admin: { email: 'admin@costs.test', password: 'Admin-pass-123' } } });
const addUser = async (email, role) => (await call('/api/owner/tenants/costs-test/users', { token: OWN, body: { user: { email, password: 'Pass-word-123', role, name: role } } })).j.user.id;
const cashId = await addUser('cash@costs.test', 'cashier');
await addUser('mgr@costs.test', 'manager');
const login = async (email, password = 'Pass-word-123') => (await call('/api/login', { body: { email, password, tenant: 'costs-test' } })).j.token;
const at = await login('admin@costs.test', 'Admin-pass-123'), mt = await login('mgr@costs.test'), ct = await login('cash@costs.test');
const sync = (token, changes, extra = {}) => call('/api/sync', { token, body: { deviceId: 'dev-' + Math.random(), since: 0, changes, limit: 10000, ...extra } }).then((r) => r.j);
const put = (t, id, r) => ({ t, id, rec: { id, ...r }, at: iso() });
const costly = (changes) => changes.filter((c) => JSON.stringify(c.rec ?? null).includes('"cost"')).map((c) => c.t + '|' + c.id);

// ----- who sees costs -----
const sees = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, seesCosts((p) => r.permissions.includes(p))]));
check('cashiers and dispensers do not, managers do', !sees.cashier && !sees.dispenser && sees.manager, JSON.stringify(sees));
check('a role that may only sell gets the narrow view', /k/.test(readView(new Set(['pos.sell'])).key) && !/k/.test(readView(new Set(['pos.sell', 'stock.receive'])).key));

// ----- going out -----
await sync(at, [put('products', 'p1', { name: 'Amox', price: 1000, cost: 600, stock: 0 }), put('products', 'p2', { name: 'ORS', price: 500, cost: 200 }),
  put('products', 'k1', { name: 'Kit', price: 3000, cost: 0, kit: { items: [{ id: 'p1', qty: 2 }, { service: true, name: 'Test', cost: 150 }] } }),
  put('batches', 'b1', { productId: 'p1', branchId: 'main', qty: 50, cost: 700, expiry: '2030-01-01', received: iso() }), put('batches', 'b2', { productId: 'p1', branchId: 'main', qty: 50, cost: 650, expiry: '2031-01-01', received: iso() })]);
const cash = await sync(ct, [], { all: true, deviceId: 'cash-till' });
check('the cashier gets medicines, batches and prices', ['p1', 'b1'].every((id) => cash.changes.some((c) => c.id === id)) && cash.changes.find((c) => c.id === 'p1').rec.price === 1000);
check('…and no cost anywhere', costly(cash.changes).length === 0, costly(cash.changes).join());
const staff = cash.changes.filter((c) => c.t === 'users');
check('…and only their own email', staff.length >= 3 && staff.every((c) => (c.id === cashId) === !!c.rec.email), JSON.stringify(staff.map((c) => [c.id === cashId, !!c.rec.email])));
const mgr = await sync(mt, [], { all: true, deviceId: 'mgr-pc' });
check('the manager gets costs', costly(mgr.changes).includes('products|p1') && costly(mgr.changes).includes('batches|b1'));

// ----- coming in: the cloud works the cost out -----
const line = (o = {}) => ({ id: 'p1', name: 'Amox', qty: 3, price: 1000, alloc: [{ batchId: 'b1', qty: 1 }, { batchId: 'b2', qty: 2 }], ...o });
const sale = (id, items, o = {}) => put('sales', id, { number: 'R-' + id, type: 'retail', branchId: 'main', date: iso(), cashier: 'cashier', userId: cashId, items, subtotal: 3000, total: 3000, paid: 3000, status: 'completed', payments: [{ method: 'cash', amount: 3000 }], ...o });
const r1 = await sync(ct, [sale('s1', [line()])], { deviceId: 'cash-till' });
const s1 = await rec('sales|s1') ;
check('a sale without costs is stored with each batch\'s own cost', Math.abs(s1.items[0].cost - (700 + 2 * 650) / 3) < 0.01, JSON.stringify(s1?.items));
check('…and the cashier\'s reply still has none', costly(r1.changes || []).length === 0);
await sync(ct, [sale('s2', [line({ cost: 1 })])], { deviceId: 'cash-till' });
check('a cost sent by such a device is not believed', (await rec('sales|s2')).items[0].cost > 600);
await sync(mt, [sale('s3', [line({ cost: 640 })])], { deviceId: 'mgr-pc' });
check('a manager\'s device keeps what it worked out', (await rec('sales|s3')).items[0].cost === 640);
await sync(ct, [sale('s4', [line({ id: 'p2', name: 'ORS', alloc: [] })])], { deviceId: 'cash-till' });
check('no batch: the medicine\'s cost', (await rec('sales|s4')).items[0].cost === 200);

// ----- the parts -----
const recs = new Map([['products|p1', { cost: 600 }], ['batches|b1', { cost: 700 }], ['products|k1', { kit: { items: [{ service: true, name: 'Test', cost: 150 }] } }]]);
const kit = fillCosts({ items: [{ id: 'k1', qty: 1, price: 3000, kit: { components: [{ id: 'p1', per: 2, alloc: [{ batchId: 'b1', qty: 2 }] }], services: [{ name: 'Test' }] } }] }, { always: true, before: null, recs }).items[0];
check('a kit: its medicines plus its services', kit.cost === 1550 && kit.kit.components[0].cost === 700, JSON.stringify(kit));
const ret = fillCosts({ returnOf: 's1', items: [{ id: 'p1', qty: -1, line: 0, alloc: [] }] }, { always: true, before: { items: [{ id: 'p1', cost: 666 }] }, recs }).items[0];
check('a return takes the cost of the sale it is of', ret.cost === 666);
const token = { id: 'd', data: { cart: [{ id: 'p1', qty: 1, cost: 5 }] } };
check('a desk token sent back without costs keeps its basket', keepBasket(token, { id: 'd', paid: 1, data: { cart: [{ id: 'p1', qty: 1 }] } }).data.cart[0].cost === 5);
check('…but a changed basket stays changed (and is refused by the desk\'s rule)', keepBasket(token, { id: 'd', data: { cart: [{ id: 'p1', qty: 2 }] } }).data.cart[0].qty === 2);
check('nothing is taken out for a full view', hideFields('products', '{"id":"a","cost":3}', 'all') === '{"id":"a","cost":3}');
check('a customer\'s email is not staff email', JSON.parse(hideFields('customers', '{"id":"a","email":"x"}', 'ke')).email === 'x');

// ----- short-expiry price, manager approval by person -----
check('no offer switched on: refused', (await call('/api/offer-price', { token: ct, body: { id: 'p1', price: 1000 } })).status === 400);
const mgrId = mgr.changes.find((c) => c.t === 'users' && c.rec.role === 'manager').id;
const byId = (password, tenant = 'costs-test') => call('/api/login', { body: { uid: mgrId, password, tenant } });
check('a manager approves by name, without their email on the till', !!(await byId('Pass-word-123')).j.token);
check('…never with a wrong password', !(await byId('wrong-pass-123')).j.token);
check('…nor without the pharmacy', !(await byId('Pass-word-123', '')).j.token);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
