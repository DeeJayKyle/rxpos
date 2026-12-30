// 1.57 in the app, on the local cloud: a price change is noted with who and when; today's mini count starts once; cash goes
// to the safe; a note reaches the next shift; a finished month is locked in the cloud too; the new reports; stock that
// expires here is offered to another branch; the cloud asks for a delivery's missing stock lines. Fictional data only.
//   node v113-checks-and-locks.mjs <base> <ownerKey>
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 600) : ''}`); };
const post = (p, body, key) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
const t = await post('/api/owner/tenants', { name: 'Two Branch Pharmacy', admin: { name: 'Ada Admin', email: 'ada@two.rx', password: 'ada-pass-1234' } }, ownerKey);
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const slug = t.tenant.slug, own = '/api/owner/tenants/' + t.tenant.id, ago = (min) => new Date(Date.now() - min * 60000).toISOString();
await Promise.all([post(own + '/branches', { branch: { id: 'b2', name: 'Ntinda branch' } }, ownerKey), post(own + '/users', { user: { name: 'Cate Cashier', email: 'cate@two.rx', role: 'cashier', password: 'cate-pass-1234' } }, ownerKey)]);
await post(own, { features: { ...t.tenant.features, cashierDesk: true, catalog: false } }, ownerKey);
const med = (id, name, more = {}) => ({ t: 'products', id, rec: { name, form: 'Tablets', unit: 'Tablet', price: 1000, cost: 400, reorder: 0, ...more } });
const lot = (p) => ({ t: 'batches', id: 'b-' + p, rec: { productId: p, batch: 'L' + p, expiry: '2031-01-31', cost: 400 } });
const mv = (id, productId, qty, branchId) => ({ t: 'movements', id, rec: { productId, qty, type: 'Opening stock', batchId: 'b-' + productId, branchId, date: ago(2880) } });
const sale = (id, more) => ({ t: 'sales', id, rec: { number: 'R-' + id, date: ago(30), total: 2000, subtotal: 2000, paid: 2000, payment: 'Cash', cashier: 'Cate Cashier', branchId: 'main', customerId: 'walk-in', customerName: 'Walk-in', items: [{ id: 'p1', name: 'Zedoxil 500mg', qty: 2, price: 1000, cost: 400 }], ...more } });
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const lastMonth = (() => { const d = new Date(new Date().toISOString().slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
const r0 = await post(own + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Two Branch Pharmacy', quietFrom: 0, quietTo: 0, drawerLimit: 100000, summaryEmails: 'owner@example.com' } },
  med('p1', 'Zedoxil 500mg'), med('p2', 'Bravocet'), { ...lot('p1'), rec: { ...lot('p1').rec, expiry: day(60) } }, lot('p2'), mv('m1', 'p1', 50, 'main'), mv('m3', 'p2', 9, 'main'),
  sale('S1', {}), sale('S3', { branchId: 'b2', total: 60000, subtotal: 60000, paid: 60000, items: [{ id: 'p1', name: 'Zedoxil 500mg', qty: 60, price: 1000, cost: 400 }] }),
  sale('S5', { discount: 500, total: 1500 }), sale('S6', { status: 'refunded', refundedBy: 'Cate Cashier', refundedAt: ago(5), refundReason: 'wrong medicine' }),
  { t: 'expenses', id: 'e1', rec: { date: lastMonth + '-15', amount: 5000, category: 'Rent', recordedBy: 'Ada Admin' } },
  { t: 'suppliers', id: 'sup', rec: { name: 'Sample Supplies' } },
  { t: 'purchases', id: 'd1', rec: { number: 'GRN-1', date: day(0), branchId: 'main', supplierId: 'sup', supplierName: 'Sample Supplies', total: 20000, paid: 20000, items: [{ productId: 'p1', name: 'Zedoxil 500mg', qty: 50, cost: 400, batchId: 'b-p1' }] } },
  { t: 'purchaseOrders', id: 'o1', rec: { number: 'PO-1', date: ago(9000), sentAt: ago(4 * 1440), status: 'Received', purchaseId: 'd1', branchId: 'main', supplierId: 'sup', items: [{ productId: 'p1', name: 'Zedoxil 500mg', qty: 100 }] } },
  { t: 'shifts', id: 'sh0', rec: { userId: 'cate', user: 'Cate Cashier', branchId: 'main', openedAt: ago(300), closedAt: ago(60), date: ago(300), float: 0, counted: 0, expected: 0, variance: 0, handover: 'Call the supplier about insulin', handoverAt: ago(60) } },
] }, ownerKey);
if (r0.error) console.log('records: ' + r0.error);

const signIn = async (email, password) => (await post('/api/login', { email, password, tenant: t.tenant.id })).token;
const [ada, cate] = await Promise.all([signIn('ada@two.rx', 'ada-pass-1234'), signIn('cate@two.rx', 'cate-pass-1234')]);
const cloud = async () => (await post('/api/sync', { deviceId: 'checker', since: 0, v: 2, changes: [] }, ada)).changes.map((c) => ({ t: c.t, ...c.rec, id: c.id, gone: c.deleted }));
const waitCloud = async (fn) => { for (let i = 0; i < 30; i++) { const l = await cloud(); if (fn(l)) return l; await wait(400); } return cloud(); };

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const p = await b.newPage(); p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
const until = async (fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(120); } return false; };
const press = (re, sel = 'body') => until((r, s) => { const x = [...document.querySelectorAll(s)].flatMap((y) => [...y.querySelectorAll('button')]).filter((y) => new RegExp(r).test(y.textContent.trim()) && !y.disabled && y.offsetParent).pop(); x?.click(); return !!x; }, 8000, re, sel);
const has = (re, sel = 'body', ms = 12000) => until((r, s) => [...document.querySelectorAll(s)].some((x) => new RegExp(r).test(x.innerText)), ms, re, sel);
const text = (sel = 'body') => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.innerText).join('\n'), sel);
const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(700); };
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
await p.type('input[autocomplete=username]', 'ada@two.rx'); await p.type('input[type=password]', 'ada-pass-1234'); await p.keyboard.press('Enter');
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);

const set = (sel, v) => p.evaluate((s, x) => { const i = [...document.querySelectorAll(s)].find((y) => y.offsetParent); const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; d.call(i, x); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
const push = (token, changes) => post('/api/sync', { deviceId: 'till-x', since: 0, changes }, token), at = () => new Date().toISOString();

// ---- shifts: the note, the safe, the month
await go('#/shifts');
check('no note is shown before a shift is open', !/insulin/.test(await text('.modal')));
await press('^Start my shift'); await p.waitForSelector('.modal input[type=number]');
await p.evaluate(() => { document.querySelector('.modal details').open = true; }); await wait(500); await set('.modal .cash-count input', '3');
check('notes counted for the float add up', Number(await p.$eval('.modal input[type=number]', (i) => i.value)) === 150000); await press('^Start shift$', '.modal');
check('the next shift sees the note from the last one', await has('Call the supplier about insulin', '.modal')); await shot('note'); await press('^Got it$', '.modal');
check('…once', await until(() => !/insulin/.test(document.querySelector('.modal')?.innerText || '')));
check('a drawer over the limit says so', await has('more cash than', '[data-testid=drawer-full]'));
await press('^Move cash to the safe$'); await p.waitForSelector('.modal input[type=number]'); await p.type('.modal input[type=number]', '120000'); await shot('safe'); await press('^Move to the safe$', '.modal');
let l = await waitCloud((x) => x.some((c) => c.t === 'cashMoves'));
check('the move is saved, and the drawer is under the limit again', l.some((c) => c.t === 'cashMoves' && c.amount === 120000 && c.reason === 'Moved to the safe') && await until(() => !document.querySelector('[data-testid=drawer-full]')));
await p.evaluate(() => document.querySelector('[data-testid=month-lock]').scrollIntoView()); await shot('month');
await p.evaluate(() => document.querySelector('[data-testid=month-lock] button').click()); await press('^Lock the month$');
l = await waitCloud((x) => x.some((c) => c.t === 'dayCloses' && c.day === lastMonth));
check('last month is locked', l.some((c) => c.t === 'dayCloses' && c.day === lastMonth && c.open === false) && await has('Locked', '[data-testid=month-lock]'));
const e1 = l.find((c) => c.id === 'e1'); const { t: _t, id: _i, gone: _g, ...exp } = e1;
const no = await push(ada, [{ t: 'expenses', id: 'e1', at: at(), rec: { ...exp, amount: 1 } }]);
check('…and the cloud refuses a change to its records, even from an administrator', (no.refusedKeys || []).includes('expenses|e1') && (await cloud()).find((c) => c.id === 'e1').amount === 5000, JSON.stringify(no).slice(0, 400));

// ---- a delivery whose stock did not arrive is asked for
const w = await push(ada, [{ t: 'purchases', id: 'd9', at: at(), rec: { number: 'GRN-9', date: at(), branchId: 'main', supplierId: 'sup', total: 400, stockIds: ['mv9'], items: [{ productId: 'p2', name: 'Bravocet', qty: 1, cost: 400, batchId: 'b-p2' }] } }]);
check('the cloud names the stock lines that did not come with a delivery', (w.wanted || []).join() === 'movements|mv9', JSON.stringify(w).slice(0, 400));
const w2 = await push(ada, [{ t: 'movements', id: 'mv10', at: at(), rec: { productId: 'p2', qty: 1, type: 'Purchase', ref: 'GRN-10', batchId: 'b-p2', branchId: 'main', date: at() } }, { t: 'purchases', id: 'd10', at: at(), rec: { number: 'GRN-10', date: at(), branchId: 'main', supplierId: 'sup', total: 400, stockIds: ['mv10'], items: [{ productId: 'p2', name: 'Bravocet', qty: 1, cost: 400, batchId: 'b-p2' }] } }]);
check('…and asks for nothing when they did', !w2.wanted, JSON.stringify(w2).slice(0, 300));

// ---- prices
await go('#/quick-edit'); await p.waitForSelector('input[aria-label="Retail of Zedoxil 500mg"]', { timeout: 10000 }); await set('input[aria-label="Retail of Zedoxil 500mg"]', '1200'); await press('^Save 1 change');
l = await waitCloud((x) => x.some((c) => c.t === 'priceChanges'));
const pc = l.find((c) => c.t === 'priceChanges');
check('a price change is noted: who, where, from what to what', pc && pc.from === 1000 && pc.to === 1200 && pc.by === 'Ada Admin' && pc.how === 'Edit prices', JSON.stringify(pc));
const mine = (await post('/api/sync', { deviceId: 'cate-1', since: 0, v: 2, changes: [] }, cate)).changes;
check('…and is not sent to a cashier', !mine.some((c) => c.t === 'priceChanges'));

// ---- reports
await go('#/reports'); await press('^Refunds & discounts$');
check('refunds and discounts under who did it', await has('Cate Cashier', 'tbody') && /wrong medicine/.test(await text()) && await has('500', 'tbody')); await shot('checks');
await press('^Compare branches$'); check('branches side by side', await has('Ntinda branch', 'tbody') && /60,000/.test(await text('tbody'))); await shot('compare');
await press('^Money$'); await press('^Suppliers$', '.page'); check('the supplier scorecard: days and what came short', await has('50%', 'tbody') && /Sample Supplies/.test(await text('tbody')), await text('tbody')); await shot('suppliers');
await press('^Price changes$'); check('price changes', await has('1,200', 'tbody')); await shot('prices');

// ---- stock
await go('#/transfers'); check('stock expiring here that sells at the other branch', await has('Zedoxil', '[data-testid=move-before-expiry]')); await shot('move');
await press('^Send to Ntinda'); check('…opens a transfer to check, nothing sent yet', await has('Zedoxil', '.modal') && !(await cloud()).some((c) => c.t === 'transfers')); await p.keyboard.press('Escape'); await wait(300); await press('^(Leave|Discard|Yes)');
await go('#/stock-count'); await shot('mini'); await p.evaluate(() => document.querySelector('[data-testid=mini-count] button').click());
l = await waitCloud((x) => x.some((c) => c.t === 'stockCounts'));
const sc = l.filter((c) => c.t === 'stockCounts');
check('today’s mini count starts, one a day per branch, blind', sc.length === 1 && /^mini-main-/.test(sc[0].id) && sc[0].blind && sc[0].productIds.length === 2, JSON.stringify(sc));

// ---- the month's email, previewed
const m = await fetch(base + '/api/summary?month=1', { headers: { Authorization: 'Bearer ' + ada } }).then((r) => r.json());
check('last month’s report can be previewed', m.month === lastMonth && /Expenses: UGX 5,000/.test(m.text || ''), JSON.stringify(m));
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await go('#/shifts'); await wait(500);
check('Shifts fits a phone', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)); await shot('phone');
check('no errors in the app', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
