// The cashier desk, end to end on the local cloud: a dispenser's till and a cashier's till, signed in at the same time.
// Off changes nothing; on, the dispenser gives a token, the stock is kept, only the cashier takes the money, the
// dispenser sees PAID and hands over; sent back and changed; a manager's PIN; and the cloud flags a till that gets round it.
//   node v106-cashier-desk.mjs <base> <ownerKey>          Fictional data only.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 500) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const t = await owner('/tenants', { name: 'Desk Pharmacy', admin: { name: 'Ada Admin', email: 'ada@desk.rx', password: 'ada-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const tid = t.tenant.id, slug = t.tenant.slug, key = '/tenants/' + tid;
check('a new pharmacy does not have the cashier desk', t.tenant.features?.cashierDesk !== true, JSON.stringify(t.tenant.features));
await owner(key + '/users', { user: { name: 'Dan Dispenser', email: 'dan@desk.rx', role: 'dispenser', password: 'dan-pass-1234' } });
await owner(key + '/users', { user: { name: 'Cate Cashier', email: 'cate@desk.rx', role: 'cashier', password: 'cate-pass-1234' } });
const settings = { name: 'Desk Pharmacy', quietFrom: 0, quietTo: 0, clientCapture: 'optional' };
await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: settings },
  { t: 'products', id: 'p1', rec: { name: 'Zedoxil 500mg', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 500, reorder: 0 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'Z1', expiry: '2031-01-01', cost: 500 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 10, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: new Date(Date.now() - 864e5).toISOString() } },
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const until = async (p, fn, ms = 20000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(150); } return false; };
const open = async (email, pw) => {
  const p = await (await b.createBrowserContext()).newPage();
  p.on('pageerror', (e) => errors.push(email + ': ' + e.message));
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
  await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales']) localStorage.setItem('rxpos-tip:' + id, '1'); });
  await p.waitForSelector('input[autocomplete=username]');
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', pw);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 20000 });
  await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
  return p;
};
const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(700); };
/** press the button whose words match, within `sel`; false when there is none */
const press = async (p, re, sel = 'body') => { const ok = await until(p, (r, s) => { const x = [...document.querySelectorAll(s + ' button')].find((y) => new RegExp(r).test(y.textContent.trim()) && !y.disabled && y.offsetParent); x?.click(); return !!x; }, 8000, re, sel); await wait(400); return ok; };
const text = (p, sel = 'body') => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.innerText).join('\n'), sel);
const has = (p, re, sel = 'body', ms = 20000) => until(p, (r, s) => [...document.querySelectorAll(s)].some((x) => new RegExp(r).test(x.innerText)), ms, re, sel);
const shot = async (p, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const add = async (p, n) => { for (let i = 0; i < n; i++) { await p.evaluate(() => document.querySelector('.product-grid .product').click()); await wait(120); } };

let [dan, cate] = await Promise.all([open('dan@desk.rx', 'dan-pass-1234'), open('cate@desk.rx', 'cate-pass-1234')]);
await go(dan, '#/pos'); await add(dan, 1);
check('with the desk off a dispenser charges as before', await has(dan, '^Charge', '.pay-row .btn.primary') && !/Send to cashier/.test(await text(dan, '.pos-cart')));
check('…and there is no Cashier Desk page in the menu', !/Cashier Desk/.test(await text(dan, '.sidebar')));
await press(dan, '^Clear all');

// the owner gives the feature, the pharmacy switches the branch on
await owner(key, { features: { ...t.tenant.features, cashierDesk: true, catalog: false } });
await owner(key + '/records', { records: [{ t: 'settings', id: 'settings', rec: { ...settings, cashierDesk: { branches: { main: new Date(Date.now() - 60000).toISOString() } } } }] });
const fresh = async (p) => { await p.reload({ waitUntil: 'networkidle2' }); await p.waitForSelector('.sidebar'); await wait(800); };
for (let i = 0; i < 4; i++) { await Promise.all([fresh(dan), fresh(cate)]); await Promise.all([go(dan, '#/pos'), go(cate, '#/pos')]); if (await has(dan, 'Send to cashier', '.pay-row', 4000)) break; }
check('with the desk on the dispenser sends to the cashier', await has(dan, '^Send to cashier', '.pay-row .btn.primary'));
check('…and sees no payment methods', await dan.evaluate(() => !document.querySelector('.pay-methods')));
check('the cashier still charges', await has(cate, '^Charge', '.pay-row .btn.primary'));
await add(dan, 4); await shot(dan, '1-dispenser-till');
await dan.keyboard.press('F9');
await dan.waitForSelector('[data-testid=desk-token]', { timeout: 10000 }).catch(() => {});
const token = (await text(dan, '[data-testid=desk-token]')).trim();
check('F9 gives a token, not a sale', /^[A-Z]1$/.test(token), token);
await shot(dan, '2-token'); await press(dan, '^Next customer');

check('the cashier sees it waiting', await has(cate, token, '.desk-strip', 30000));
check('its 4 tablets are kept: the cashier can sell 6', await has(cate, '6 left', '.product-grid'), await text(cate, '.product-grid'));
await go(cate, '#/cashier'); await shot(cate, '3-desk-cashier');
await cate.type('input[aria-label="Token number"]', token.toLowerCase()); await cate.keyboard.press('Enter');
check('typing the token opens it on the till', await has(cate, 'Token ' + token, '.desk-open', 10000));
await shot(cate, '4-cashier-till');
await add(cate, 1);
check('the cashier cannot change it', await cate.evaluate(() => document.querySelectorAll('.cart-line').length === 1 && document.querySelector('.cart-lines').inert) && /4,000/.test(await text(cate, '.pay-row')), await text(cate, '.pos-cart'));
await cate.keyboard.press('F9');
check('the payment is recorded', await has(cate, 'R-', '.modal, .receipt', 10000), await text(cate));
await shot(cate, '5-paid');

check('the dispenser is told it is PAID', await has(dan, token + ' PAID', '.desk-strip', 30000));
await shot(dan, '6-paid');
await press(dan, token + ' PAID', '.desk-strip'); await press(dan, '^Medicine handed over');
check('handed over: it leaves the list', await until(dan, () => !document.querySelector('.desk-paid')));

// sent back, changed, sent again
await add(dan, 2); await dan.keyboard.press('F9'); await dan.waitForSelector('[data-testid=desk-token]');
const token2 = (await text(dan, '[data-testid=desk-token]')).trim(); await press(dan, '^Next customer');
check('the next token follows', token2 === token[0] + '2', token2);
await go(cate, '#/cashier'); await has(cate, token2, '.desk-row', 30000);
await press(cate, '^Send back', '.desk-row'); await cate.keyboard.type('wants one'); await press(cate, '^Send back', '.modal, .dialog, [role=dialog]');
check('sent back: the dispenser is told why', await has(dan, 'wants one', '.desk-strip', 30000));
await go(cate, '#/customers');
await go(dan, '#/cashier'); await shot(dan, '7-sent-back');
await press(dan, '^Change', '.desk-row');
check('…and has it on the till to change', await until(dan, () => location.hash.startsWith('#/pos') && document.querySelectorAll('.cart-line').length === 1 && !document.querySelector('.cart-lines').inert), await text(dan, '.pos-cart'));

// the cashier is away: a manager approves this one
await press(dan, '^Take payment here');
await dan.evaluate(() => { const s = [...document.querySelectorAll('.refund-approve select')].pop(); const o = [...s.options].find((x) => /Ada/.test(x.textContent)); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); });
await dan.type('.refund-approve input[type=password]', 'ada-pass-1234'); await press(dan, '^Approve$');
check('a manager\'s password lets this one be paid here', await has(dan, '^Charge', '.pay-row .btn.primary', 15000), await text(dan, '.modal'));
await dan.keyboard.press('F9'); await has(dan, 'R-', '.modal, .receipt', 10000);
await wait(2500);
await go(dan, '#/customers'); await go(dan, '#/pos'); await add(dan, 1); await dan.keyboard.press('F9'); await dan.waitForSelector('[data-testid=desk-token]'); await press(dan, '^Next customer');
check('away from the till a cashier gets a notice', await has(cate, 'to pay: ', '.popups', 30000)); await shot(cate, '8-notice');

// what the cloud holds
const signIn = async (email, pw) => { const s = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, tenant: slug }) }).then((r) => r.json()); return s.token; };
const [ada, danTok] = await Promise.all([signIn('ada@desk.rx', 'ada-pass-1234'), signIn('dan@desk.rx', 'dan-pass-1234')]);
const sync = (tok, changes = []) => fetch(base + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ since: 0, changes, deviceId: 'dev-' + tok.slice(-6) }) }).then((r) => r.json());
const all = async (tb) => { const r = await sync(ada); return (r.changes || []).filter((c) => c.t === tb && !c.deleted).map((c) => ({ ...c.rec, id: c.id })); };
const sales = await all('sales'), paid = sales.find((s) => s.desk), own = sales.find((s) => s.payApproval);
check('the sale: the cashier took it, the dispenser is on it', sales.length === 2 && paid?.cashier === 'Cate Cashier' && paid?.desk?.by === 'Dan Dispenser' && paid?.desk?.token === token, JSON.stringify(sales).slice(0, 400));
check('the manager\'s approval is on the other', own?.payApproval?.by === 'Ada Admin' && own?.cashier === 'Dan Dispenser', JSON.stringify(own));
check('stock left only on payment', (await all('movements')).filter((m) => m.type === 'Sale').reduce((a, m) => a + m.qty, 0) === -6);
check('nothing honest is flagged', !(await all('anomalies')).some((a) => a.kind === 'desk'), JSON.stringify(await all('anomalies')));
const now = new Date().toISOString();
const sneaky = { id: 'sneak', number: 'R-SNEAK', date: now, type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Zedoxil 500mg', qty: 1, price: 1000, cost: 500, alloc: [] }], subtotal: 1000, discount: 0, tax: 0, total: 1000, paid: 1000, payment: 'Cash', customerId: 'walk-in', cashier: 'Dan Dispenser', status: 'completed' };
await sync(danTok, [{ t: 'sales', id: 'sneak', at: now, op: 'op-sneak', rec: sneaky }]);
check('an out-of-date till that charges anyway is reported to the owner', (await all('anomalies')).some((a) => a.kind === 'desk' && a.saleId === 'sneak' && /may not accept/.test(a.detail)), JSON.stringify(await all('anomalies')));
const tok2 = (await all('drafts')).find((d) => d.kind === 'desk');
const r = await sync(danTok, [{ t: 'drafts', id: tok2.id, at: new Date().toISOString(), op: 'op-tamper', rec: { ...tok2, data: { ...tok2.data, discount: 3000 } } }]);
check('the cloud refuses a changed token', r.refused === 1 || (r.refusedKeys || []).length === 1, JSON.stringify({ ...r, changes: undefined }));
check('no errors on either till', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
