// An edit made with no internet that the cloud refuses is taken back on that device (1.60; the owner's live test, step
// 8zb): today's app, run as the Windows app, edits a sale offline; the day is closed elsewhere; back online the sale, its
// stock and the totals are as they were, and the person is told why. Fictional data only.
//   node v118-refused-offline.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { asDesktopApp, APP_ARGS } from './appmode.mjs';
import { deviceRecords, deviceKv, deviceOutboxCount } from './devicedata.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400) : ''}`); };
const call = (p, body, token) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const owner = (p, body) => call('/api/owner' + p, body, ownerKey);
const PW = 'made-up-pass-1';
const T = (await owner('/tenants', { name: 'Refused Edit Pharmacy', admin: { name: 'Ada Admin', email: 'ada@refused.rx', password: PW } })).tenant, key = '/tenants/' + T.id;
await owner(key, { features: { catalog: false } });
const day = new Date(Date.now() + 3 * 3600e3 - 864e5).toISOString().slice(0, 10), at = day + 'T09:00:00.000Z'; // yesterday in Uganda
await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Refused Edit Pharmacy', quietFrom: 0, quietTo: 0, clientCapture: 'optional' } },
  { t: 'products', id: 'p1', rec: { name: 'Pretendol', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 400 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'L1', expiry: '2031-01-31', cost: 400 } },
  { t: 'movements', id: 'm0', rec: { productId: 'p1', batchId: 'b1', qty: 50, type: 'Opening stock', date: at, branchId: 'main' } },
  { t: 'sales', id: 's1', rec: { number: 'R-0001', date: at, type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Pretendol', qty: 5, price: 1000, cost: 400, alloc: [{ batchId: 'b1', qty: 5 }] }], subtotal: 5000, discount: 0, tax: 0, total: 5000, paid: 5000, payment: 'Cash', cashier: 'Ada Admin', status: 'paid' } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', batchId: 'b1', qty: -5, type: 'Sale', ref: 'R-0001', date: at, branchId: 'main' } },
] });
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: APP_ARGS });
const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: 1366, height: 860 });
const cloud = await asDesktopApp(p, base);
const toasts = []; await p.exposeFunction('__toast', (t) => toasts.push(t));
await p.evaluateOnNewDocument(() => setInterval(() => document.querySelectorAll('.toast').forEach((t) => { if (!t.__said) { t.__said = 1; window.__toast(t.innerText); } }), 100));
const until = async (fn, ms = 25000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await wait(250); } return false; };
const press = (re, root = 'body') => p.evaluate((s, r) => { const x = [...([...document.querySelectorAll(r)].at(-1)?.querySelectorAll('button') || [])].find((e) => e.offsetWidth && !e.disabled && new RegExp(s).test(e.textContent.trim())); x?.click(); return !!x; }, re, root);
const mine = async () => { const all = await deviceRecords(p), of = (t) => all.filter((x) => x.t === t).flatMap((x) => x.rs); return { sale: of('sales').find((s) => s.id === 's1'), stock: of('movements').reduce((a, m) => a + Number(m.qty), 0), audit: of('audit').filter((a) => /edit/i.test(a.action)).length }; };
await p.goto(base + '/' + T.slug, { waitUntil: 'networkidle2' }); await wait(500);
await p.type('input[autocomplete=username]', 'ada@refused.rx'); await p.type('input[type=password]', PW); await press('^Sign in');
await p.waitForSelector('.sidebar', { timeout: 20000 });
check('the device has the sale', await until(async () => (await mine()).sale?.total === 5000));
await wait(1500); await p.keyboard.press('Escape');

cloud.set('down');
await p.evaluate(() => { location.hash = '#/sales'; });
await until(() => p.evaluate(() => !!document.querySelector('.act-edit'))); await p.evaluate(() => document.querySelector('.act-edit')?.click());
await until(() => p.evaluate(() => /Edit sale/.test(document.querySelector('.modal')?.innerText || '')));
const typed = await p.evaluate(() => { const set = (i, v) => { Object.getOwnPropertyDescriptor(i instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
  const m = document.querySelector('.modal'), q = [...m.querySelectorAll('tbody input')].find((i) => i.value === '5'); if (q) set(q, '3');
  for (const i of m.querySelectorAll('input, textarea')) if (/reason|why/i.test(i.placeholder + (i.closest('label')?.innerText || '')) && !i.value) set(i, 'typed wrong'); return !!q; });
await wait(400); await press('^Save', '.modal'); await wait(900); await press('^(Save|Yes|Confirm)', '.modal');
const off = await until(async () => { const x = await mine(); return x.sale?.total === 3000 && x.stock === 47; }, 8000);
check('offline, the edit is on the device: 3 packs, 2 back in stock', typed && off, [await mine(), await p.evaluate(() => document.querySelector('.modal')?.innerText.slice(0, 300))]);

const ada = (await call('/api/login', { email: 'ada@refused.rx', password: PW, tenant: T.slug })).token;
await call('/api/sync', { v: 2, deviceId: 'dev-a', since: 0, changes: [{ op: crypto.randomUUID(), t: 'dayCloses', id: 'main:' + day, at: new Date().toISOString(), rec: { branchId: 'main', day, open: false, closedBy: 'Ada Admin', closedAt: new Date().toISOString(), snapshot: { sales: 1, total: 5000 } } }] }, ada);
cloud.set('up'); await p.evaluate(() => window.dispatchEvent(new Event('rxpos-refresh')));
check('back online, the sale is as it was on the device', await until(async () => (await mine()).sale?.total === 5000), await mine());
const after = await mine();
check('…its stock and its audit line too', after.stock === 45 && after.audit === 0, after);
check('…the person is told why', await until(async () => toasts.some((t) => /day is closed/.test(t)), 5000), toasts);
check('…nothing waits to be sent again, and the edit is kept for review', (await until(async () => (await deviceOutboxCount(p)) === 0)) && (await deviceKv(p, 'sync-rejected'))?.some((e) => e.t === 'sales' && /closed/.test(e.reason)));
const rows = (await owner(key + '/records?t=movements')).rows;
check('the cloud has the same stock', rows.reduce((a, r) => a + Number(r.rec.qty), 0) === 45, rows.length);
await b.close(); await owner(key + '/delete', { confirm: T.slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
