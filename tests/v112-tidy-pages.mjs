// The tidier pages in the app (29 Dec 2026, each part approved by the owner).
//   node v112-tidy-pages.mjs <base> <ownerKey>          Fictional data only.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { count } from '../src/plural.ts';
const [base, ownerKey] = process.argv.slice(2), SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 500) : ''}`); };
check('words for one and for many', count(1, 'batch', 'batches') === '1 batch' && count(0, 'sale') === '0 sales' && count(1200, 'item') === '1,200 items');
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const t = await post('/api/owner/tenants', { name: 'Tidy Pages Pharmacy', admin: { name: 'Ada Admin', email: 'ada@pages.rx', password: 'ada-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const slug = t.tenant.slug, own = '/api/owner/tenants/' + t.tenant.id, ago = (d) => new Date(Date.now() - d * 864e5).toISOString(), date = ago(0.01);
await post(own + '/users', { user: { name: 'Dee Dispenser', email: 'dee@pages.rx', role: 'dispenser', password: 'dee-pass-1234' } });
await post(own + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Tidy Pages Pharmacy', quietFrom: 0, quietTo: 0 } },
  { t: 'products', id: 'p1', rec: { name: 'Zedoxil', form: 'Tablets', unit: 'Tablet', price: 100, cost: 40, reorder: 10 } },
  { t: 'products', id: 'p2', rec: { name: 'Neverstock', form: 'Tablets', unit: 'Tablet', price: 100, cost: 40, reorder: 10 } }, // never stocked: not "low"
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'L1', expiry: ago(-20).slice(0, 10), cost: 40 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 5, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: ago(3) } },
  { t: 'customers', id: 'c1', rec: { name: 'Test Client', phone: '0700000000', type: 'Retail' } },
  { t: 'sales', id: 's1', rec: { number: 'R1', date, type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Zedoxil', qty: 10, price: 100, cost: 40, alloc: [] }], subtotal: 1000, discount: 0, tax: 0, total: 1000, payment: 'Cash', paid: 1000, customerId: 'walk-in', customerName: 'Walk-in Customer', cashier: 'Ada Admin', status: 'completed' } },
] });
const b = await puppeteer.launch({ executablePath: CHROME, headless: true }), errors = [];
const until = async (p, fn, ms = 12000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(120); } return false; };
const open = async (email) => {
  const p = await (await b.createBrowserContext()).newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.setViewport({ width: 1366, height: 860 });
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' });
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', email.split('@')[0] + '-pass-1234'); await p.keyboard.press('Enter');
  await p.waitForSelector('.sidebar', { timeout: 20000 }); await until(p, () => /Synced/.test(document.querySelector('.pill.clock')?.innerText || ''), 15000); await wait(900);
  return p;
};
const [p, dee] = await Promise.all([open('ada@pages.rx'), open('dee@pages.rx')]);
const go = async (h, q = p) => { await q.evaluate((x) => { location.hash = x; }, h); await wait(900); };
const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const press = (sel, re) => p.evaluate((s, src) => { const x = [...document.querySelectorAll(s)].find((e) => new RegExp(src).test(e.textContent.trim())); x?.click(); return !!x; }, sel, re.source);

// ---- the dashboard ----
await go('#/');
const cards = (q) => q.evaluate(() => [...document.querySelectorAll('.dash-cell[data-widget]')].map((x) => x.dataset.widget));
const mine = await cards(p);
check('the dashboard starts with its main cards', mine.length >= 5 && mine.length <= 7 && mine.includes('figures') && !mine.includes('bento'), mine.join());
await go('#/', dee); const hers = await cards(dee);
check('…and staff without sales figures start with the stock cards', hers.includes('health') && !hers.includes('figures'), hers.join());
check('nothing needs action: no stock warning card', !(await p.$('.stock-controls')));
check('the set-up card is one line; its title opens the steps', await p.evaluate(() => { const c = document.querySelector('.setup-card'), l = c.querySelector('.setup-steps'); const was = l.hidden; c.querySelector('.setup-open').click(); return was && /of 6 done/.test(c.innerText); }) && await until(p, () => !document.querySelector('.setup-steps').hidden, 2000));
await press('.period-chips button', /^6M$/); await wait(700);
check('one period for the page: 6M shows the chart by month and the top 10 of 6 months', await p.evaluate(() => /month by month/.test(document.querySelector('.chart-card h3').innerText) && /last 6 months/.test(document.querySelector('[data-widget=top] h3').innerText) && !document.querySelector('.chart-card .seg')), await p.evaluate(() => document.querySelector('.chart-card').innerText.slice(0, 200)));
await press('.period-chips button', /^Today$/); await shot('dash');

// ---- lists ----
const head = () => p.evaluate(() => { const h = document.querySelector('.page-head'), seen = (x) => x.getClientRects().length > 0; return { cols: [...h.querySelectorAll('.col-chooser-wrap')].filter(seen).length, dl: [...document.querySelectorAll('.page .export-btn')].filter(seen).length, inHead: [...h.querySelectorAll('.export-btn')].filter(seen).length, tools: [...document.querySelectorAll('.dt-tools')].filter(seen).length, loose: [...document.querySelectorAll('.page .btn')].filter((x) => seen(x) && !x.closest('.export-drop') && /^(CSV|PDF|Export CSV)$/.test(x.innerText.trim())).length }; });
const odd = [];
for (const h of ['/sales', '/medicines', '/inventory', '/expiry', '/customers', '/cash-book', '/users', '/stock-card', '/reorder']) { await go('#' + h); const x = await head(); if (x.dl !== 1 || x.inHead !== 1 || x.cols !== 1 || x.loose) odd.push(h + JSON.stringify(x)); }
check('each list: its columns and one Download beside the title, no loose CSV or PDF button', !odd.length, odd.join(' '));
await go('#/expiry'); await p.evaluate(() => document.querySelector('.page-head .export-btn').click()); await wait(300);
check('Download offers the PDF and the spreadsheet', await p.evaluate(() => { const d = document.querySelector('.export-drop'); const wide = (re) => [...d.querySelectorAll('.btn')].some((x) => re.test(x.innerText) && [...x.querySelectorAll('.tool-label')].every((l) => l.getBoundingClientRect().width > 15 && getComputedStyle(l).fontSize !== '0px')); return !!d.getClientRects().length && wide(/PDF/) && wide(/CSV/); }));
check('one batch is "1 batch"', await p.evaluate(() => /^1 batch\b(?!es)/.test(document.querySelector('.page-head .sub').innerText)), await p.evaluate(() => document.querySelector('.page-head .sub').innerText)); await shot('expiry');
const messy = [];
for (const h of ['/proformas', '/purchases', '/returns', '/suppliers']) { await go('#' + h); const x = await p.evaluate(() => ({ th: [...document.querySelectorAll('.page thead')].filter((e) => e.getClientRects().length).length, search: !!document.querySelector('.page-head input'), dl: [...document.querySelectorAll('.page .export-btn')].length, line: !!document.querySelector('.page .empty') })); if (x.th || x.search || x.dl || !x.line) messy.push(h + JSON.stringify(x)); }
check('an empty list is one line, without headings, search or Download', !messy.length, messy.join(' '));
await go('#/medicines'); await p.evaluate(() => document.querySelector('.page-head .col-chooser-wrap > button').click()); await wait(200);
check('Table, Board and Gallery are inside the Columns button', await p.evaluate(() => !!document.querySelector('.col-chooser .view-switch')) && await p.evaluate(() => { [...document.querySelectorAll('.view-switch button')].find((x) => x.title === 'Board').click(); return true; }) && await until(p, () => !!document.querySelector('.dv-board'), 3000));
await p.keyboard.press('Escape'); await p.evaluate(() => { if (!document.querySelector('.view-switch')) document.querySelector('.page-head .col-chooser-wrap > button').click(); }); await wait(200);
await p.evaluate(() => [...document.querySelectorAll('.view-switch button')].find((x) => x.title === 'Table').click()); await wait(300); await p.keyboard.press('Escape');
await go('#/users'); await p.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => /Dee/.test(r.innerText)).querySelector('.row-more').click()); await wait(300);
check('a user\'s row: Edit, and the rest under the three dots', await p.evaluate(() => { const r = [...document.querySelectorAll('tbody tr')].find((x) => /Dee/.test(x.innerText)); return r.querySelectorAll('.actions .btn').length === 1 && ['Password', 'Disable', 'Delete'].every((w) => [...document.querySelectorAll('.ctx-menu button')].some((x) => x.textContent.trim() === w)); })); await p.keyboard.press('Escape');

// ---- dates follow the device's choice ----
await go('#/appearance'); await press('button', /^YYYY-MM-DD$/); await wait(300);
check('Appearance: text size and dates first, the rest under More choices', await p.evaluate(() => { const m = document.querySelector('.more-choices'); return !m.open && !m.contains(document.querySelector('.text-size-presets')); })); await shot('appearance');
await go('#/sales'); const cell = () => p.evaluate(() => document.querySelector('td[data-label=Date]')?.title || '');
check('Sales History writes dates the way Appearance says', /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(await cell()), await cell());

// ---- folded sections still reachable ----
await go('#/device');
check('This device: its sections are folded, with Security, Keyboard and Updates among them', await p.evaluate(() => { const f = [...document.querySelectorAll('.device-page details.fold')], n = f.map((x) => x.querySelector('summary').innerText.trim()); return f.length >= 6 && f.every((x) => !x.open) && ['Security', 'Keyboard shortcuts', 'Updates and app version', 'Receipt printer'].every((w) => n.includes(w)); }), await p.evaluate(() => [...document.querySelectorAll('details.fold')].map((x) => x.open + x.innerText).join('|'))); await shot('device');
await go('#/reorder'); await press('.reorder-acts button', /^Order settings$/); await wait(200);
check('Reorder: the days open from Order settings', await p.evaluate(() => { const c = document.querySelector('#order-settings'); return !c.hidden && c.querySelectorAll('input, select').length >= 3; })); await shot('reorder');
await go('#/branches'); const low = await p.evaluate(() => { const c = document.querySelector('.branch-card'); const shut = !c.open; c.open = true; return { shut, now: document.querySelector('.branches-now, .bn-fig')?.closest('.card')?.innerText || '', kv: [...c.querySelectorAll('.kv')].find((k) => /Low/.test(k.textContent))?.textContent }; });
check('Branches: details folded; only the stocked medicine counts as low', low.shut && /1 low/.test(low.now) && /stock1$/.test(low.kv || ''), JSON.stringify({ ...low, now: low.now.slice(-120) }));
await go('#/settings');
const st = await p.evaluate(() => ({ labels: [...document.querySelectorAll('.settings-group-label')].map((x) => x.textContent.trim()), danger: !!document.querySelector('.settings-row.danger') }));
check('Settings: three headings, and no Restore button among the everyday ones', ['Pharmacy', 'Staff and devices', 'Data and online'].every((x) => st.labels.includes(x)) && !st.danger, JSON.stringify(st)); await shot('settings');
await press('.settings-row', /^Data & backup/); await wait(700);
check('…it is at the end of Data & backup', await p.evaluate(() => /Restore default settings/.test(document.querySelector('.settings-row.danger')?.innerText || '')));
await press('.settings-row', /^Appearance/); check('…a page under the headings opens', await until(p, () => location.hash === '#/appearance', 3000));
// ---- on a phone ----
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await go('#/sales');
const ph = await p.evaluate(() => { const r = document.querySelector('tbody tr:has(.actions)'); return { btns: [...r.querySelectorAll('.actions .btn')].filter((x) => x.getClientRects().length).length, more: !!r.querySelector('.row-more')?.getClientRects().length, views: !!document.querySelector('.col-chooser-wrap.has-views')?.getClientRects().length, wide: document.documentElement.scrollWidth - innerWidth }; });
check('phone: one button and the three dots on a sale; Table, Board and Gallery can still be chosen', ph.btns === 1 && ph.more && ph.views && ph.wide <= 1, JSON.stringify(ph)); await shot('phone-sales');
check('no page errors', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
