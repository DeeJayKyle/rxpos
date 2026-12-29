// The tidied side menu in the app (30 Dec 2026, each part approved by the owner).
//   node v111-side-menu.mjs <base> <ownerKey>          Fictional data only.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2), SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 500) : ''}`); };
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const t = await post('/api/owner/tenants', { name: 'Tidy Menu Pharmacy', admin: { name: 'Ada Admin', email: 'ada@tidy.rx', password: 'ada-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const slug = t.tenant.slug, own = '/api/owner/tenants/' + t.tenant.id, ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
await post(own + '/users', { user: { name: 'Cate Cashier', email: 'cate@tidy.rx', role: 'cashier', password: 'cate-pass-1234' } });
const med = (id, qty, exp) => [{ t: 'products', id, rec: { name: 'Zedoxil ' + id, form: 'Tablets', unit: 'Tablet', price: 100, cost: 40, reorder: 10 } }, { t: 'batches', id: 'b' + id, rec: { productId: id, batch: 'L' + id, expiry: exp, cost: 40 } }, { t: 'movements', id: 'm' + id, rec: { productId: id, qty, type: 'Opening stock', batchId: 'b' + id, branchId: 'main', date: ago(30) } }];
await post(own + '/records', { records: [{ t: 'settings', id: 'settings', rec: { name: 'Tidy Menu Pharmacy', quietFrom: 0, quietTo: 0 } }, ...med('p1', 50, ago(5).slice(0, 10)), ...med('p2', 3, '2031-01-31')] });
const b = await puppeteer.launch({ executablePath: CHROME, headless: true }), errors = [];
const open = async (email, view, touch) => {
  const c = await b.createBrowserContext(), p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.setViewport(view);
  if (touch) { const cdp = await p.createCDPSession(); await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }] }).catch(() => {}); await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true }); }
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', email.split('@')[0] + '-pass-1234'); await p.keyboard.press('Enter');
  await p.waitForSelector('.sidebar', { timeout: 20000 }); await until(p, () => /Synced/.test(document.querySelector('.pill.clock')?.innerText || ''), 15000); await wait(900);
  return p;
};
const until = async (p, fn, ms = 12000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(120); } return false; };
const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(900); };
const shot = async (p, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const names = (p) => p.evaluate(() => [...document.querySelectorAll('.sidebar nav a .grow')].map((x) => x.textContent));

const small = { width: 1366, height: 700 };
const [p, till, phone] = await Promise.all([open('ada@tidy.rx', small), open('cate@tidy.rx', small), open('ada@tidy.rx', { width: 390, height: 800, isMobile: true, hasTouch: true })]);
const m = await p.evaluate(() => { const nav = document.querySelector('.sidebar nav'), n = [...document.querySelectorAll('.sidebar .count')].map((x) => ({ in: x.closest('a').title, urgent: x.classList.contains('urgent'), bg: getComputedStyle(x).backgroundColor }));
  return { over: nav.scrollHeight - nav.clientHeight, heads: [...document.querySelectorAll('.nav-head')].map((x) => x.textContent).join(), n, more: document.querySelector('.nav-all')?.textContent, branch: document.querySelector('.store-branch')?.textContent || '', shift: document.querySelector('.shift-line')?.textContent, cut: [...document.querySelectorAll('.side-foot .grow')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; });
check('a small laptop shows the everyday menu without scrolling', m.over <= 1, JSON.stringify(m));
check('Money and Reports are under Office; "More pages (n)" in plain words', /Office/.test(m.heads) && /^More pages \(\d+\)$/.test(m.more || ''), JSON.stringify(m));
const exp = m.n.find((x) => /Expiry/.test(x.in)), low = m.n.find((x) => /Medicines/.test(x.in));
check('a number says what it counts', /1 medicine expired or expiring soon \(1 expired\)/.test(exp?.in) && /running low/.test(low?.in), JSON.stringify(m.n));
check('…red only for expired stock', exp?.urgent && exp.bg === 'rgb(198, 37, 51)' && !low?.urgent && low?.bg !== exp.bg, JSON.stringify(m.n));
check('one branch: its name isn\'t repeated; the names at the foot fit', !m.branch && m.cut === 0, JSON.stringify(m));
check('it says no shift is open', m.shift === 'No shift open', m.shift); await shot(p, 'pc');

await go(p, '#/expenses');
const tabs = () => p.evaluate(() => ({ sets: [...document.querySelectorAll('.hub-sets a')].map((x) => x.textContent).join(), on: document.querySelector('.hub-sets a.on')?.textContent, tabs: [...document.querySelectorAll('.hub-tab')].map((x) => x.textContent).join() }));
let s = await tabs(); await shot(p, 'money');
check('Money shows three sets, and only the open set\'s tabs', s.sets === 'Expenses,Cash & Banks,Debts & Loans' && s.on === 'Expenses' && s.tabs === 'Expenses,Payroll & HR', JSON.stringify(s));
await p.evaluate(() => [...document.querySelectorAll('.hub-sets a')][2].click()); await wait(800); s = await tabs();
check('…Debts & Loans opens its own three', s.on === 'Debts & Loans' && s.tabs === 'Debtors,Creditors,Loans', JSON.stringify(s));
await go(p, '#/expenses'); await p.evaluate(() => [...document.querySelectorAll('.page a')].find((x) => x.textContent === 'Categories')?.click());
check('Expense Categories opens from a button on Expenses', await until(p, () => /Expense Categories/.test(document.querySelector('.page h1')?.textContent || '')) && (await tabs()).on === 'Expenses');

check('the cashier starts with the built-in menu', (await names(till)).includes('Customers'), (await names(till)).join());
await go(p, '#/settings'); await p.evaluate(() => [...document.querySelectorAll('.settings-side button, .settings-side [role=button], .settings-side a')].find((x) => /^Menu/.test(x.innerText.trim()))?.click());
await until(p, () => !!document.querySelector('.role-menu'));
const roleNow = () => p.evaluate(() => ({ offered: [...document.querySelectorAll('.role-menu label.check')].map((x) => x.innerText.trim()), preview: document.querySelector('.role-preview')?.innerText }));
let r = await roleNow();
check('an administrator sees a cashier\'s pages, and none the role can\'t open', r.offered.includes('Customers') && !r.offered.includes('Money') && /Cashier will see/.test(r.preview), JSON.stringify(r));
await p.evaluate(() => [...document.querySelectorAll('.role-menu label.check')].find((x) => x.innerText.trim() === 'Customers').querySelector('input').click()); await wait(300); r = await roleNow();
check('…the preview changes before saving', !/Customers/.test(r.preview) && /More pages/.test(r.preview), r.preview);
await p.evaluate(() => document.querySelector('.role-menu').scrollIntoView()); await shot(p, 'role');
await p.evaluate(() => document.querySelector('form[data-setting=menu] .form-actions .btn.primary').click());
check('…saved, the cashier\'s own menu follows', await until(till, () => ![...document.querySelectorAll('.sidebar nav a .grow')].some((x) => x.textContent === 'Customers'), 30000), (await names(till)).join());
await go(till, '#/customers'); check('…and the page still opens', await until(till, () => /Customers/.test(document.querySelector('.page h1')?.textContent || '')));

const bars = await phone.evaluate(() => [...document.querySelectorAll('.bottom-nav :is(a, button)')].map((x) => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), urgent: !!x.querySelector('.bar-count.urgent') })));
check('phone: the Stock button counts what needs attention', bars.some((x) => /^Stock 2$/.test(x.t) && x.urgent), JSON.stringify(bars)); await shot(phone, 'phone');
await phone.evaluate(() => [...document.querySelectorAll('.bottom-nav button')].pop().click()); await phone.waitForSelector('.mega-sheet'); await wait(500);
const mg = await phone.evaluate(() => { const g = [...document.querySelectorAll('.mega-group')], f = g.at(-1), tops = [...f.querySelectorAll('a')].map((x) => Math.round(x.getBoundingClientRect().top)); return { foot: f.innerText.replace(/\s+/g, ' ').trim(), row: new Set(tops).size === 1, n: document.querySelectorAll('.mega-item').length }; });
check('More: Settings, This Device and Get help are one row at the end', /^Settings This Device Get help$/i.test(mg.foot) && mg.row, JSON.stringify(mg)); await shot(phone, 'more');
await phone.type('.mega-search input', 'loan'); await wait(300); const f = await phone.evaluate(() => [...document.querySelectorAll('.mega-found strong')].map((x) => x.textContent)); await shot(phone, 'more-find');
check('…and a page is found by name', f[0] === 'Loans', f.join()); await phone.keyboard.press('Enter');
check('…Enter opens it', await until(phone, () => location.hash.includes('/loans') && !document.querySelector('.mega-sheet')));

const tab = await open('ada@tidy.rx', { width: 1180, height: 820, hasTouch: true, isMobile: true }, true);
const rail = await tab.evaluate(() => ({ rail: document.querySelector('.shell').classList.contains('rail'), coarse: matchMedia('(pointer: coarse)').matches }));
check('a tablet starts with the icon menu', rail.rail && rail.coarse, JSON.stringify(rail)); await shot(tab, 'tablet');
await tab.evaluate(() => document.querySelector('.rail-btn').click()); await tab.reload({ waitUntil: 'networkidle2' }); await wait(1500);
check('…widened once, it stays wide', await tab.evaluate(() => !document.querySelector('.shell').classList.contains('rail')));
await go(p, '#/pos'); const foot = await p.evaluate(() => { const r = [...document.querySelectorAll('.side-foot a')].map((x) => x.getBoundingClientRect()); return { over: r.some((x, i) => i && x.top < r[i - 1].bottom - 1), low: Math.round(r.at(-1).bottom) }; });
check('beside the till, the foot\'s icons don\'t overlap', !foot.over && foot.low <= 700, JSON.stringify(foot)); await shot(p, 'till');
check('no page error', !errors.length, errors.join(' | '));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
