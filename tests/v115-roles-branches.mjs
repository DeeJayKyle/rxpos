// More than one role for a person, and each branch's work kept to the people working there: the staff form, the question
// after signing in, a change refused at another branch, a role changed elsewhere counting at once, and the cloud's side.
//   node v115-roles-branches.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const call = (p, body, token) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
const owner = async (p, body) => (await call('/api/owner' + p, body, ownerKey)).json();
const PW = 'made-up-pass-1';
const T = await owner('/tenants', { name: 'Two Branches Pharmacy', admin: { name: 'Ada Admin', email: 'ada@two.rx', password: PW } });
const key = '/tenants/' + T.tenant.id, slug = T.tenant.slug;
for (const [name, role] of [['Sam Store', 'dispenser'], ['Cate Cashier', 'cashier']]) await owner(key + '/users', { user: { name, email: name.split(' ')[0].toLowerCase() + '@two.rx', role, password: PW } });
const at = new Date().toISOString();
const sale = (id, branchId) => ({ t: 'sales', id, rec: { number: id, date: at, type: 'retail', branchId, items: [{ id: 'p1', name: 'Pretendol', qty: 1, price: 1000, cost: 400, alloc: [{ batchId: 'b1', qty: 1 }] }], subtotal: 1000, discount: 0, tax: 0, total: 1000, paid: 1000, payment: 'Cash', customerId: 'walk-in', cashier: 'Ada Admin', status: 'completed' } });
await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Two Branches Pharmacy', quietFrom: 0, quietTo: 0, clientCapture: 'optional' } },
  { t: 'branches', id: 'main', rec: { name: 'Hill Road' } }, { t: 'branches', id: 'b2', rec: { name: 'Lake Road' } },
  { t: 'products', id: 'p1', rec: { name: 'Pretendol', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 400 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'L1', expiry: '2031-01-31', cost: 400 } },
  ...['main', 'b2'].map((branchId) => ({ t: 'movements', id: 'm-' + branchId, rec: { productId: 'p1', batchId: 'b1', qty: 50, type: 'Opening stock', date: at, branchId } })),
  sale('S-HERE', 'main'), sale('S-THERE', 'b2'),
] });
const signIn = async (email) => (await call('/api/login', { email, password: PW, tenant: slug })).json();
const push = async (token, changes, since = 0) => (await call('/api/sync', { v: 2, deviceId: 'd-' + token.slice(-6), client: 'v115', since, changes, limit: 1000 }, token)).json();

// ---- the cloud
check('the cloud says it knows several roles', (await (await call('/api/health')).json()).severalRoles === true);
const ada = await signIn('ada@two.rx');
const all = await push(ada.token, []);
const people = Object.fromEntries((all.changes || []).filter((c) => c.t === 'users').map((c) => [c.rec.name, { id: c.id, ...c.rec }]));
const sam = people['Sam Store'], cate = people['Cate Cashier'];
const save = (rec, token = ada.token) => push(token, [{ op: crypto.randomUUID(), t: 'users', id: rec.id, rec, at: new Date().toISOString() }]);
const refused = (r) => r.refused;
const samPass = (await signIn('sam@two.rx')).token;
const medicine = (n) => [{ op: crypto.randomUUID(), t: 'products', id: 'p1', rec: { id: 'p1', name: 'Pretendol', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 400, shelf: n }, at: new Date().toISOString() }];
check('a dispenser may not change a medicine', refused(await push(samPass, medicine('A1'))) === 1);
await save({ ...sam, roles: ['pharmacist'], updatedAt: new Date().toISOString() });
check('…with the pharmacist role added the same sign-in may, at once', refused(await push(samPass, medicine('A2'))) === 0);
const again = await signIn('sam@two.rx');
check('signing in gives the first role as before, and the others beside it', again.user.role === 'dispenser' && JSON.stringify(again.user.roles) === '["pharmacist"]', JSON.stringify(again.user));
const catePass = (await signIn('cate@two.rx')).token;
check('nobody gives themselves another role', refused(await save({ ...cate, roles: ['manager'], updatedAt: new Date().toISOString() }, catePass)) === 1);
await save({ ...cate, roles: ['admin'], updatedAt: new Date().toISOString() });
check('administrator as an extra role gives nothing', refused(await push(catePass, medicine('A3'))) === 1);
await save({ ...cate, roles: [], branchIds: ['b2'], updatedAt: new Date().toISOString() });

// ---- the app
const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const until = async (p, fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(150); } return false; };
const open = async (email, ask) => {
  const p = await (await b.createBrowserContext()).newPage();
  p.on('pageerror', (e) => errors.push(email + ': ' + e.message));
  if (ask) await p.evaluateOnNewDocument(() => { try { if (location.protocol !== 'about:') sessionStorage.setItem('rxpos-shift-questions', '1'); } catch { /* not yet */ } });
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
  await p.waitForSelector('input[autocomplete=username]');
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', PW);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 20000 });
  await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
  return p;
};
const press = (p, re, sel = 'button') => p.evaluate((r, s) => { const x = [...document.querySelectorAll(s)].find((e) => new RegExp(r).test(e.innerText.trim())); x?.click(); return !!x; }, re, sel);
const text = (p, sel = 'body') => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.innerText).join('\n'), sel);

const p = await open('ada@two.rx', true);
check('someone who works at two branches is asked which, before the shift', await until(p, () => document.querySelectorAll('.branch-choice [role=radio]').length === 2) && !/Start your shift/.test(await text(p)));
await p.evaluate(() => document.querySelector('[data-branch=main]').click()); await press(p, '^Work here');
check('then the shift is asked about', await until(p, () => /Start your shift/.test(document.body.innerText)));
await press(p, '^(Not now|Cancel)'); await wait(400);
await p.evaluate(() => { location.hash = '#/sales'; }); await wait(900);
check('Sales History opens on the branch worked at', /S-HERE/.test(await text(p, '.content')) && !/S-THERE/.test(await text(p, '.content')));
await p.select('.content select[aria-label=Branch]', 'all'); await wait(400);
check('…and an administrator can look at all of them', /S-THERE/.test(await text(p, '.content')));
const stock = async () => (await push(ada.token, [])).changes.filter((c) => c.t === 'movements').length;
const before = await stock();
await p.evaluate(() => { const r = [...document.querySelectorAll('.content tr')].find((x) => /S-THERE/.test(x.innerText)); (r?.querySelector('button[aria-label*="View"], button[title*="View"], a, button') || r)?.click(); });
await wait(600);
const canRefund = await press(p, '^Refund or return');
if (!canRefund) console.log('the sale row: ' + await p.evaluate(() => [...document.querySelectorAll('.content tr')].find((x) => /S-THERE/.test(x.innerText))?.outerHTML.slice(0, 900)));
await p.waitForSelector('.modal form select', { timeout: 5000 }).catch(() => {});
await p.evaluate(() => { const x = document.querySelector('.modal form select'); if (x) { x.value = [...x.options].find((o) => o.value && o.value !== 'Other')?.value; x.dispatchEvent(new Event('change', { bubbles: true })); } });
await wait(300);
await p.evaluate(() => document.querySelector('.modal form button[type=submit]')?.click()); await wait(1200);
check('a refund of another branch\'s sale is refused, and says where to do it', canRefund && /This belongs to Lake Road/.test(await text(p)), (await text(p, '.modal, .toast, .toasts')).slice(0, 300));
await wait(1500);
check('…and no stock moved', (await stock()) === before);

// a phone at a pharmacy with two branches: the top bar fits, and what opens stays on the screen
await p.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
const inside = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel), r = e?.getBoundingClientRect(); return !!r?.width && r.left >= 0 && r.right <= document.documentElement.clientWidth; }, sel);
for (const w of [360, 390]) {
  await p.setViewport({ width: w, height: 740, isMobile: true, hasTouch: true }); await p.evaluate(() => { location.hash = '#/reports'; }); await wait(900);
  check(`a phone ${w} wide: the page is no wider than the screen, with the account button on it`, (await p.evaluate(() => document.documentElement.scrollWidth <= screen.width && innerWidth === screen.width)) && await inside('.account-btn'), await p.evaluate(() => document.documentElement.scrollWidth + ' ' + innerWidth));
  await p.evaluate(() => document.querySelector('.range-btn').click()); await wait(300);
  check('…the date choices open on the screen', await inside('.range-pop'));
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('.help-q')?.click()); await wait(500);
  check('…and so does the page\'s help', await inside('.page-tip'));
  check('…without widening the page', (await p.evaluate(() => document.documentElement.scrollWidth)) === w);
}
await p.setViewport({ width: 1366, height: 900 }); await wait(300);

// the staff form
await p.evaluate(() => { location.hash = '#/users'; }); await wait(900);
check('the staff list names both roles', /Dispenser and Pharmacist/.test(await text(p, '.content')), (await text(p, '.content')).slice(0, 300));

await press(p, '^Roles'); await wait(400);
check('ready-made roles are offered, and none is added by itself', await p.evaluate(() => document.querySelectorAll('[data-idea]').length === 4));
await p.evaluate(() => document.querySelector('[data-idea=storekeeper]').click()); await wait(400); await press(p, '^Add role'); await wait(500);
check('…a storekeeper can be added; no stray marks on the cards', /Storekeeper\n/.test(await text(p, '.branch-grid')) && !/^"$/m.test(await text(p, '.branch-grid')));

// someone who works at one branch, on a device set to the other one
const c = await open('cate@two.rx', false);
check('a device set to a branch that isn\'t theirs asks, and offers only theirs', await until(c, () => document.querySelectorAll('.branch-choice [role=radio]').length === 1 && /Lake Road/.test(document.querySelector('.branch-choice').innerText)));
await press(c, '^Work here'); await wait(500);
check('…and they work there', /Lake Road/.test(await text(c, '.branch-pill')));
check('a cashier has no medicines page', !(await c.evaluate(() => !!document.querySelector('.sidebar a[href="#/medicines"]'))));
await save({ ...cate, role: 'cashier', roles: ['pharmacist'], branchIds: ['b2'], updatedAt: new Date(Date.now() + 1000).toISOString() });
check('a role given elsewhere counts at once, without signing in again', await until(c, () => /Cashier and Pharmacist/.test(document.querySelector('.account-who')?.innerText || ''), 40000), await text(c, '.account-who'));
check('no error on any page', errors.filter((e) => !/This belongs to/.test(e)).length === 0, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
