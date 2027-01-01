// The 2026-12 audit's faults, in the app (fictional pharmacy): a web device keeps recent months only, so a recall, the
// controlled drugs register, the stock card, a customer's total, the dashboard's long periods and the cash book must
// bring in what is older; the till's quantity box; a page this role can't open; a damaged note; an overpayment.
//   node v108-audit-fixes.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(typeof x === 'string' ? x : JSON.stringify(x)).replace(/\s+/g, ' ').slice(0, 1200) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
for (const x of (await owner('/tenants')).tenants || []) if (x.name === 'Audit Fixes Pharmacy') await owner('/tenants/' + x.id + '/delete', { confirm: x.slug });
const T = await owner('/tenants', { name: 'Audit Fixes Pharmacy', admin: { name: 'Ada Admin', email: 'ada@fixes.rx', password: 'ada-pass-1234' } });
if (!T.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(T)); process.exit(1); }
const key = '/tenants/' + T.tenant.id, slug = T.tenant.slug;
await owner(key + '/users', { user: { name: 'Cate Cashier', email: 'cate@fixes.rx', role: 'cashier', password: 'cate-pass-1234' } });
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
const sale = (id, days, customerId, name, qty, more = {}) => ({ t: 'sales', id, rec: { number: id, date: ago(days), type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Morfex 10mg', qty, price: 1000, cost: 400, alloc: [{ batchId: 'b1', qty }] }], subtotal: qty * 1000, discount: 0, tax: 0, total: qty * 1000, paid: qty * 1000, payment: 'Cash', customerId, customerName: name, cashier: 'Ada Admin', status: 'completed', ...more } });
const out1 = (id, days, qty) => ({ t: 'movements', id, rec: { productId: 'p1', batchId: 'b1', qty: -qty, type: 'Sale', date: ago(days), branchId: 'main', user: 'Ada Admin' } });
await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Audit Fixes Pharmacy', quietFrom: 0, quietTo: 0, clientCapture: 'optional' } },
  { t: 'products', id: 'p1', rec: { name: 'Morfex 10mg', generic: 'Morphine', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 400, reorder: 0, controlled: true, barcode: '9010001' } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'LOT-7', expiry: '2031-01-31', cost: 400, received: ago(200).slice(0, 10) } },
  { t: 'movements', id: 'm0', rec: { productId: 'p1', batchId: 'b1', qty: 400, type: 'Opening stock', date: ago(200), branchId: 'main', user: 'Ada Admin' } },
  { t: 'customers', id: 'c1', rec: { name: 'Grace Old', phone: '0772000001', type: 'Retail' } }, { t: 'customers', id: 'c2', rec: { name: 'Peter New', phone: '0772000002', type: 'Retail' } },
  sale('S-OLD', 130, 'c1', 'Grace Old', 40), out1('m1', 130, 40), sale('S-NEW', 1, 'c2', 'Peter New', 20), out1('m2', 1, 20),
  sale('S-DEBT', 1, 'c2', 'Peter New', 5, { paid: 0, payment: 'Credit' }), out1('m3', 1, 5),
  { t: 'notes', id: 'n1', rec: { title: 'Fridge rules', body: 'Keep it at 2 to 8' } },
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const until = async (p, fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(150); } return false; };
const open = async (email, pw) => {
  const p = await (await b.createBrowserContext()).newPage();
  p.on('pageerror', (e) => errors.push(email + ': ' + e.message));
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
  await p.waitForSelector('input[autocomplete=username]');
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', pw);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 20000 });
  await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
  return p;
};
const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(700); };
const text = (p, sel = '.content') => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.innerText).join('\n'), sel);
const has = (p, re, sel = '.content', ms = 15000) => until(p, (r, s) => [...document.querySelectorAll(s)].some((x) => new RegExp(r).test(x.innerText)), ms, re, sel);
const press = async (p, re, sel = 'body') => { const ok = await until(p, (r, s) => { const x = [...document.querySelectorAll(s + ' button')].find((y) => new RegExp(r).test(y.textContent.trim()) && !y.disabled && y.offsetParent); if (x) x.click(); return !!x; }, 8000, re, sel); await wait(400); return ok; };

const [p, cate] = await Promise.all([open('ada@fixes.rx', 'ada-pass-1234'), open('cate@fixes.rx', 'cate-pass-1234')]);
const kept = await p.evaluate(() => new Promise((res) => { const r = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]); r.then((l) => res(l.length)); }));
check('the app is open', kept >= 0);

// recall: the sale 130 days ago is found too
await go(p, '#/controlled');
await press(p, 'recall', '.content');
await p.evaluate(() => { const i = [...document.querySelectorAll('.content input')].find((x) => /batch/i.test(x.placeholder + (x.getAttribute('aria-label') || ''))); i?.focus(); });
await p.keyboard.type('lot-7');
check('batch recall finds who bought it before this device\'s history', await has(p, 'Grace Old') && await has(p, 'Peter New'), await text(p));
check('…and lists them as people to call', await has(p, 'Grace Old', '[data-testid="recall-calls"]'), await text(p, '[data-testid="recall-calls"]'));
await p.screenshot({ path: `${out}/recall.png` });
await p.evaluate(() => document.querySelector('[data-testid="recall-calls"] input[type=checkbox]')?.click()); await wait(800);
await go(p, '#/controlled'); check('…ticking one keeps that they were reached', await p.evaluate(() => [...document.querySelectorAll('[data-testid="recall-calls"] input[type=checkbox]')].some((x) => x.checked)));

// the stock card's running balance ends at the stock
await p.evaluate(() => { location.hash = '#/'; }); await wait(300);
await go(p, '#/stock-card');
check('the stock card starts from the balance brought forward, never below zero', await has(p, 'brought forward') && await has(p, '335') && await p.evaluate(() => { const n = [...document.querySelectorAll('.content table tbody tr')].map((r) => r.lastElementChild.innerText.trim()); return n.length === 3 && n.includes('360') && n.includes('335') && !n.some((x) => x.startsWith('-')); }), await text(p));
await p.screenshot({ path: `${out}/stock-card.png` });

// a customer's total
await go(p, '#/customers');
if (await press(p, '^Include older', '.content')) await wait(1500);
check('a customer whose only purchase is old has the right total', await has(p, 'Grace Old[\\s\\S]*40,000'), await text(p));

// the cash book agrees with the Banks page
await go(p, '#/cashbook');
if (!/Cash Book/.test(await text(p))) await go(p, '#/cash-book');
// this month's book: on the 1st, yesterday's 20,000 sale was last month's and is already in the opening balance
const opening = new Date(Date.now() - 864e5).getMonth() === new Date().getMonth() ? '40,000' : '60,000';
check('the cash book starts from the money already there', await has(p, 'Opening balance\\s*(UGX)?\\s*' + opening), await text(p));

// overpayment
await go(p, '#/debtors');
await press(p, 'payment|pay', '.content table');
await p.waitForSelector('.modal', { timeout: 5000 }).catch(() => {});
await p.evaluate(() => { const i = document.querySelector('.modal .money-input input'); i?.focus(); i?.select(); });
await p.keyboard.type('9000'); await press(p, '^(Save|Record)', '.modal');
check('a payment above the debt is asked about, not saved at once', await has(p, 'More than is owed', 'body'), await text(p, '.modal'));
await press(p, '^Cancel', 'body'); await p.keyboard.press('Escape'); await wait(300); await p.keyboard.press('Escape'); await wait(300);

// a damaged note
await go(p, '#/notes');
check('a note stored without its blocks opens', await has(p, 'Fridge rules', 'body') && !/Something went wrong/.test(await text(p, 'body')));

// the quantity box
await go(p, '#/pos');
await p.waitForSelector('.product-grid .product'); await p.evaluate(() => document.querySelector('.product-grid .product').click());
await p.waitForSelector('.pos-cart .qty input');
const q = '.pos-cart .qty input', val = () => p.$eval(q, (x) => x.value);
await p.click(q); await p.keyboard.type('25');
check('a click selects the number: typing 25 makes 25, not 125', (await val()) === '25', await val());
await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace');
check('…it can be emptied while typing', (await val()) === '', await val());
await p.keyboard.type('12');
check('…and the new number counts at once', (await val()) === '12' && /12,000/.test(await text(p, '.pos-cart')), await val());
await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace');
await p.keyboard.down('Control'); await p.keyboard.press('Enter'); await p.keyboard.up('Control'); await wait(500);
check('…a sale with an empty box is not charged', await p.evaluate(() => !!document.querySelector('.pos-cart .cart-line')), await text(p, '.pos-cart'));

// a page this role can't open
await go(cate, '#/expenses');
check('a cashier who opens a page that is not theirs is told so', await has(cate, 'Your role can’t open this page'), await text(cate));
check('no errors on the pages', errors.length === 0, errors.slice(0, 3).join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
