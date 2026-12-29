// Putting back the stock of a delivery that arrived without it, in the app on the local cloud: only the deliveries
// really missing stock are flagged (not an old unpaid one, nor one whose invoice number was corrected), nothing is
// added without a yes, it goes in once, and "Stock is right already" adds nothing.
//   node v109-delivery-put-back.mjs <base> <ownerKey>          Fictional data only.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 500) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const t = await owner('/tenants', { name: 'Put Back Pharmacy', admin: { name: 'Ada Admin', email: 'ada@putback.rx', password: 'ada-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const slug = t.tenant.slug, ago = (n) => new Date(Date.now() - n * 864e5).toISOString(), day = (n) => new Date(Date.now() + 3 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
const med = (id, name) => ({ t: 'products', id, rec: { name, form: 'Tablets', unit: 'Tablet', price: 500, cost: 200, reorder: 0 } });
const grn = (n, date, items, more = {}) => ({ t: 'purchases', id: 'g' + n, rec: { number: 'GRN-B-00' + n, invoice: '', supplierName: 'Sample Supplier', date, receivedBy: 'Dan Till', branchId: 'main', total: 1000, paid: 1000, items, ...more } });
const item = (p, name, qty, more = {}) => ({ productId: p, name, qty, cost: 210, batch: 'L' + p, expiry: '2031-01-31', ...more });
await owner('/tenants/' + t.tenant.id + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Put Back Pharmacy', quietFrom: 0, quietTo: 0 } },
  med('p1', 'Zedoxil 500mg'), med('p2', 'Bravocet'), med('p3', 'Oldimol'), med('p4', 'Countaxin'),
  grn(1, day(1), [item('p1', 'Zedoxil 500mg', 40)]),                                              // really missing
  { t: 'batches', id: 'b2', rec: { productId: 'p2', batch: 'Lp2', expiry: '2031-01-31', cost: 210 } },
  { t: 'movements', id: 'm2', rec: { productId: 'p2', batchId: 'b2', qty: 10, type: 'Purchase', ref: 'TYPO-1', branchId: 'main', date: ago(1) } },
  grn(2, day(1), [item('p2', 'Bravocet', 10, { batchId: 'b2' })], { invoice: 'RIGHT-1' }),         // whole; its invoice number was corrected
  { t: 'movements', id: 'm3', rec: { productId: 'p3', qty: 10, type: 'Purchase', ref: 'GRN-B-003', branchId: 'main', date: ago(120) } },
  grn(3, day(120), [item('p3', 'Oldimol', 10)], { paid: 0 }),                                      // whole, unpaid, older than the web app's history
  { t: 'movements', id: 'm4', rec: { productId: 'p4', qty: 7, type: 'Stock count', ref: 'Count', branchId: 'main', date: new Date().toISOString() } },
  grn(4, day(2), [item('p4', 'Countaxin', 7)]),                                                    // missing, but counted since
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const p = await b.newPage(); p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
const until = async (fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(120); } return false; };
const press = (re, sel = 'body') => until((r, s) => { const x = [...document.querySelectorAll(s + ' button')].find((y) => new RegExp(r).test(y.textContent.trim()) && !y.disabled && y.offsetParent); x?.click(); return !!x; }, 8000, re, sel);
const has = (re, sel = 'body') => until((r, s) => [...document.querySelectorAll(s)].some((x) => new RegExp(r).test(x.innerText)), 12000, re, sel);
const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const row = (n) => p.evaluate((x) => [...document.querySelectorAll('tbody tr')].find((r) => r.innerText.includes(x))?.innerText || '', 'GRN-B-00' + n);
const view = (n) => until((x) => { const r = [...document.querySelectorAll('tbody tr')].find((y) => y.innerText.includes(x)); const v = r && [...r.querySelectorAll('button')].find((y) => /View/.test(y.textContent)); v?.click(); return !!v; }, 8000, 'GRN-B-00' + n);
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
await p.type('input[autocomplete=username]', 'ada@putback.rx'); await p.type('input[type=password]', 'ada-pass-1234'); await p.keyboard.press('Enter');
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
await p.evaluate(() => { location.hash = '#/purchases'; }); await wait(1000);
await until(() => { const x = [...document.querySelectorAll('button, a')].find((y) => /^Purchase History/.test(y.textContent.trim()) && y.offsetParent); x?.click(); return !!x; }, 8000);
await has('GRN-B-003');
const rows = await Promise.all([1, 2, 3, 4].map(row));
check('the deliveries whose stock never went in say No stock', /No stock/.test(rows[0]) && /No stock/.test(rows[3]), JSON.stringify(rows));
check('one whose invoice number was corrected does not', rows[1] && !/No stock/.test(rows[1]), rows[1]);
check('an old unpaid one, whose stock lines this device does not keep, does not', rows[2] && !/No stock/.test(rows[2]), rows[2]);
await shot('list');

const token = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ada@putback.rx', password: 'ada-pass-1234', tenant: t.tenant.id }) })).json()).token;
const cloud = async () => (await (await fetch(base + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ deviceId: 'checker', since: 0, v: 2, changes: [] }) })).json()).changes.map((c) => ({ t: c.t, ...c.rec, id: c.id }));
const added = async (id) => (await cloud()).filter((m) => m.t === 'movements' && m.productId === id && m.type === 'Purchase');

await view(1); check('View says which stock is missing', await has('1 line of this delivery never added its stock', '.missing-stock'));
await shot('view');
await press('^Put the stock back'); await has('Put back the stock of GRN-B-001');
await shot('ask');
check('it asks first, with the medicine and quantity', await has('Zedoxil 500mg: 40 ×'));
await press('^Not now'); await wait(1200);
check('Not now adds nothing', (await added('p1')).length === 0);
await press('^Put the stock back'); await press('^Yes, put the stock back');
check('it says the stock is in', await has('The stock of GRN-B-001 is in'));
let m = []; for (let i = 0; i < 40 && !m.length; i++) { m = await added('p1'); if (!m.length) await wait(250); }
check('the stock went in once, under the delivery, with a fixed id', m.length === 1 && m[0].qty === 40 && m[0].ref === 'GRN-B-001' && m[0].id === 'stockback-g1-0-40', JSON.stringify(m));
check('the medicine has the latest bought cost', (await cloud()).find((x) => x.t === 'products' && x.id === 'p1')?.cost === 210);
check('the notice is gone', await until(() => !document.querySelector('.missing-stock')));
await p.keyboard.press('Escape'); await wait(500);
check('and so is the flag in the list', !/No stock/.test(await row(1)), await row(1));

await view(4); await press('^Put the stock back');
check('a medicine counted since the delivery is pointed out first', await has('Check first: Countaxin'));
await press('^Not now'); await wait(300);
await press('^Stock is right already'); await press('^Yes, stock is right');
check('Stock is right already: the notice goes', await until(() => !document.querySelector('.missing-stock')));
await wait(1500);
check('and nothing was added to stock', (await added('p4')).length === 0);
check('no page errors', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
