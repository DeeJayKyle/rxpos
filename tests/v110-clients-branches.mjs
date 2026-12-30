// 1.56 in the app, on the local cloud: a client saved twice is merged after a yes and separated again; a branch asks
// another for stock and it is sent once; every branch on one screen; the cashier desk's report; home deliveries, whose
// money is recorded once. And in the cloud: the credit limit counts a merged client's debt; a cashier can't merge.
//   node v110-clients-branches.mjs <base> <ownerKey>          Fictional data only.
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
const r0 = await post(own + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Two Branch Pharmacy', quietFrom: 0, quietTo: 0, homeDeliveries: true, cashierDesk: { branches: { main: ago(9999) } } } },
  med('p1', 'Zedoxil 500mg', { reorder: 10 }), med('p2', 'Bravocet'), lot('p1'), lot('p2'), mv('m1', 'p1', 4, 'main'), mv('m2', 'p1', 60, 'b2'), mv('m3', 'p2', 9, 'main'),
  { t: 'customers', id: 'c1', rec: { name: 'Sarah Nakato', phone: '0772 123 456', address: 'Plot 4, Ntinda', creditLimit: 6000 } },
  { t: 'customers', id: 'c2', rec: { name: 'Nakato Sarah', phone: '+256772123456', allergies: 'Penicillin' } },
  { t: 'customers', id: 'c3', rec: { name: 'Peter Okello', phone: '0701 000 111' } },
  sale('S1', { customerId: 'c1', customerName: 'Sarah Nakato', payment: 'Credit', paid: 0, total: 3000, subtotal: 3000 }),
  sale('S2', { customerId: 'c2', customerName: 'Nakato Sarah', payment: 'Credit', paid: 0, date: ago(60) }),
  sale('S3', { branchId: 'b2', total: 7000, subtotal: 7000, paid: 7000 }),
  sale('S4', { desk: { id: 'tk1', token: 'A1', by: 'Dan', byId: 'x', sentAt: ago(50) } }),
  { t: 'drafts', id: 'tk1', rec: { kind: 'desk', status: 'paid', branchId: 'main', token: 'A1', userId: 'x', userName: 'Dan', sentAt: ago(50), expiresAt: ago(-70), total: 2000, count: 1, data: { cart: [] } } },
  { t: 'drafts', id: 'tk2', rec: { kind: 'desk', status: 'waiting', branchId: 'main', token: 'A2', userId: 'x', userName: 'Dan', sentAt: ago(150), expiresAt: ago(30), total: 5000, count: 1, data: { cart: [] } } },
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
const type = async (sel, v) => { await p.waitForSelector(sel, { timeout: 8000 }); await p.click(sel, { clickCount: 3 }); await p.type(sel, v); };
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
await p.type('input[autocomplete=username]', 'ada@two.rx'); await p.type('input[type=password]', 'ada-pass-1234'); await p.keyboard.press('Enter');
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);

// ---- the same client twice
await go('#/customers');
check('Customers says a client may be saved twice', await press('^Saved twice'));
check('…found by the same phone written two ways', await has('Same phone', '.modal')); await press('^Compare', '.modal');
check('…both are shown, with what each owes and the allergy', await has('3,000', '.merge-grid') && /2,000/.test(await text('.merge-grid')) && /Penicillin/.test(await text('.merge-grid')), await text('.merge-grid')); await shot('merge');
await p.evaluate(() => [...document.querySelectorAll('.merge-grid label')].find((x) => /Sarah Nakato/.test(x.innerText))?.querySelector('input').click());
await press('^Merge…', '.modal');
check('it asks first, with what they will owe together', await has('owes UGX 5,000')); await press('^Merge$');
let l = await waitCloud((x) => x.some((c) => c.id === 'c2' && c.mergedInto));
check('merged by a link; the sale is stored as it was', l.find((c) => c.id === 'c2')?.mergedInto === 'c1' && l.find((s) => s.id === 'S2')?.customerId === 'c2' && /Penicillin/.test(l.find((c) => c.id === 'c1')?.allergies || ''), JSON.stringify(l.filter((c) => c.t === 'customers')));
await p.keyboard.press('Escape'); await wait(400);
const rows = await text('tbody');
check('the list shows one client who owes both debts', /Sarah Nakato/.test(rows) && !/Nakato Sarah/.test(rows) && /5,000/.test(rows), rows);

const push = (token, changes) => post('/api/sync', { deviceId: 'till-x', since: 0, changes }, token);
const c3 = l.find((c) => c.id === 'c3'), at = () => new Date().toISOString();
const no = await push(cate, [{ t: 'customers', id: 'c3', at: at(), rec: { name: c3.name, phone: c3.phone, mergedInto: 'c1' } }]);
check('the cloud refuses a merge by a cashier', no.refused === 1 && no.applied === 0, JSON.stringify({ a: no.applied, r: no.refused }));
await push(cate, [{ t: 'sales', id: 'S9', at: at(), rec: { ...sale('S9', { customerId: 'c1', customerName: 'Sarah Nakato', payment: 'Credit', paid: 0 }).rec, date: at() } }]);
l = await waitCloud((x) => x.some((a) => a.t === 'anomalies' && a.kind === 'credit'));
check('the credit limit counts the merged debt (5,000 owed + 2,000 is over 6,000)', l.some((a) => a.t === 'anomalies' && a.kind === 'credit' && a.saleNumber === 'R-S9'), JSON.stringify(l.filter((a) => a.t === 'anomalies')));
await press('^Saved twice'); check('Separate is offered', await has('Nakato Sarah', '.modal')); await press('^Separate', '.modal'); await press('^Separate$');
l = await waitCloud((x) => x.some((c) => c.id === 'c2' && c.mergedInto === ''));
check('separated again', l.find((c) => c.id === 'c2')?.mergedInto === ''); await p.keyboard.press('Escape'); await wait(400);
check('…and listed with their own debt', /Nakato Sarah[\s\S]*2,000/.test(await text('tbody')), await text('tbody'));

// ---- every branch on one screen
check('with two branches, Branches is in the menu', /Branches/.test(await text('.sidebar nav')));
await go('#/branches');
check('all branches: each one\'s sales today, and together', await has('7,000|7K', '[data-branch=b2]') && await has('Together', '.branches-now'), await text('.branches-now')); await shot('branches');
await p.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true }); await wait(800); await has('Together', '.branches-now', 20000); await until(() => !document.querySelector('.splash, .boot-splash, #splash')); await wait(1800); // the size change reloads the page
const fit = await p.evaluate(() => { return { over: document.documentElement.scrollWidth - innerWidth, bottom: Math.round([...document.querySelectorAll('.bn-row')].pop()?.getBoundingClientRect().bottom), bar: Math.round(document.querySelector('.bottom-nav, .tabbar, .bottom-bar')?.getBoundingClientRect().top || 722), clip: [...document.querySelectorAll('.bn-fig strong')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; });
check('…on one phone screen above the bottom buttons, nothing cut off', fit.over <= 1 && fit.bottom <= fit.bar && !fit.clip, JSON.stringify(fit)); await shot('branches-phone');
await p.setViewport({ width: 1366, height: 900 }); await wait(400);

// ---- a branch asks for stock
await go('#/transfers'); await press('^Ask for stock'); await press('^Add what is low here', '.modal');
check('what is low here is suggested from what they can spare', await has('Zedoxil', '.modal tbody'), await text('.modal')); await shot('ask'); await press('^Send request', '.modal');
l = await waitCloud((x) => x.some((q) => q.t === 'transfers' && q.status === 'Requested'));
const ask0 = l.find((q) => q.t === 'transfers');
check('a request is saved and no stock has moved', ask0?.status === 'Requested' && ask0.fromId === 'b2' && ask0.items[0].qty === 16 && !l.some((m) => /^Transfer/.test(m.type || '')), JSON.stringify(ask0));
await go('#/branches');
await until(() => { const c = [...document.querySelectorAll('.branch-card')].find((x) => /Ntinda/.test(x.innerText)); const y = [...(c?.querySelectorAll('button') || [])].find((x) => /Switch|Use|Work/.test(x.textContent)); y?.click(); return !!y; }); await press('^Switch$'); await wait(500);
await go('#/transfers'); check('the other branch sees it to answer', await has('1 request to answer')); await press('^Requests'); await press('^Send it');
check('…with the quantity asked for filled in', await has('asked for 16', '.modal')); await press('^Send stock', '.modal');
l = await waitCloud((x) => x.some((q) => q.id === ask0.id && q.status === 'In transit'));
const out = l.filter((m) => m.type === 'Transfer out');
check('sent: the same record, on its way, its stock taken once', l.find((q) => q.id === ask0.id)?.status === 'In transit' && l.filter((q) => q.t === 'transfers').length === 1 && out.length === 1 && out[0].qty === -16 && out[0].branchId === 'b2', JSON.stringify(out));
await go('#/branches'); await until(() => { const c = [...document.querySelectorAll('.branch-card')].find((x) => !/Ntinda/.test(x.innerText)); const y = [...(c?.querySelectorAll('button') || [])].find((x) => /Switch|Use|Work/.test(x.textContent)); y?.click(); return !!y; }); await press('^Switch$'); await wait(500);

// ---- the cashier desk's report
await go('#/cashier'); await press('^Report$'); await press('^7 days$', '[data-testid=desk-report]'); // not "Today": just after midnight the tokens are yesterday's
check('the desk report: the wait, one not collected, one not paid in time', await has('20 min', '[data-testid=desk-report]') && /A1/.test(await text('[data-testid=desk-report]')) && /A2/.test(await text('[data-testid=desk-report]')), await text('[data-testid=desk-report]')); await shot('desk-report');

// ---- home deliveries
await go('#/deliveries'); await press('^New delivery'); await type('.modal input', 'R-S1'); await press('R-S1', '.modal .picker-list');
check('the client\'s phone and address are filled in', await until(() => /Ntinda/.test(document.querySelector('.modal textarea')?.value || '')));
await type('.modal input[aria-label="Delivery fee"]', '3000'); await shot('delivery'); await press('^Save delivery', '.modal');
check('it waits to be sent, with what is still to be paid', await has('Medicine UGX 3,000 not paid', '.hd-row') && /Fee UGX 3,000/.test(await text('.hd-row')), await text('.page'));
await press('^Send out'); await type('.modal input[list]', 'Rider Moses'); await press('^On the way', '.modal'); await has('On the way', '.hd-row .badge');
await press('^Delivered', '.hd-row'); await press('^Delivered$', '.modal, [role=dialog], [role=alertdialog]'); await press('^Not paid', '.filter-chips');
await press('^Medicine paid', '.hd-row'); await press('^Yes, record'); await press('^Fee paid', '.hd-row'); await press('^The rider keeps it');
l = await waitCloud((x) => x.some((d) => d.t === 'homeDeliveries' && d.feeTo && d.collectedAt));
const hd = l.find((d) => d.t === 'homeDeliveries'), pays = l.filter((x) => x.t === 'payments');
check('delivered and paid: the debt is recorded once, the rider kept the fee', hd?.status === 'Delivered' && hd.feeTo === 'rider' && pays.length === 1 && pays[0].amount === 3000 && pays[0].partyId === 'c1' && !l.some((x) => x.t === 'cashMoves'), JSON.stringify([hd, pays])); await press('^All$', '.filter-chips'); await shot('deliveries');
// a fee paid in cash goes into the open shift's drawer, once; without a shift it is refused
const me = l.find((u) => u.t === 'users' && u.email === 'ada@two.rx');
await press('^New delivery'); await type('.modal input', 'R-S4'); await press('R-S4', '.modal .picker-list');
await type('.modal input[inputmode=tel]', '0772000111'); await type('.modal textarea', 'Kira Road'); await type('.modal input[aria-label="Delivery fee"]', '4000'); await press('^Save delivery', '.modal');
await press('^Fee paid', '[data-delivery=R-S4]'); await press('^Cash, into my drawer', '.modal');
check('a cash fee needs an open shift', await has('Start your shift first'));
await push(ada, [{ t: 'shifts', id: 'sh1', at: at(), rec: { user: me.name, userId: me.id, branchId: 'main', openedAt: at(), float: 0, openingFloat: 0 } }]);
for (let i = 0; i < 20 && !(await has('Paid', '[data-delivery=R-S4]', 300)); i++) { await press('^Cash, into my drawer', '.modal'); await wait(700); }
l = await waitCloud((x) => x.some((c) => c.t === 'cashMoves'));
const fees = l.filter((c) => c.t === 'cashMoves');
check('…then it is one pay-in on that shift', fees.length === 1 && fees[0].amount === 4000 && fees[0].kind === 'in' && fees[0].shiftId === 'sh1' && l.some((d) => d.t === 'homeDeliveries' && d.saleNumber === 'R-S4' && d.feeTo === 'drawer'), JSON.stringify(fees));
await go('#/settings'); await press('^Alerts'); check('Settings has the low-stock text', await has('Text me when a medicine runs low', '[data-testid=low-sms]')); await shot('low-sms');
check('no page error', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
