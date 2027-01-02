// The phone's own ways (1.62), with real touches, as the Android app: a row swiped left opens it and never does anything
// else, a scroll or a short swipe opens nothing; the search box stays in view; the till's filters are one line; a long
// report starts as its first five rows with the whole table one tap away (and in the PDF); each person's bottom buttons
// go with them to another phone.
//   node v120-phone-touch.mjs <base> <ownerKey>          Fictional data only.
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { asDesktopApp, APP_ARGS } from './appmode.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + JSON.stringify(x).slice(0, 400) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const PW = 'made-up-pass-1', N = String(Date.now() % 1e6), EMAIL = `tia${N}@phone.rx`;
const T = await owner('/tenants', { name: 'Phone Touch ' + N, admin: { name: 'Pia Admin', email: EMAIL, password: PW } });
const key = '/tenants/' + T.tenant.id, day = new Date(Date.now() - 86400000).toISOString();
await owner(key, { features: { ...T.tenant.features, catalog: false, weather: false, promos: false } });
await owner(key + '/branches', { branch: { id: 'b2', name: 'Lake Road' } });
const made = await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Phone Touch Pharmacy', quietFrom: 0, quietTo: 0 } },
  { t: 'products', id: 'p1', rec: { name: 'Calmex Extra Strength 500mg Tabs', generic: 'calmexol', form: 'Tablets', unit: 'Tablet', price: 500, cost: 300, reorder: 0, rx: true, packs: [{ name: 'Strip', size: 10 }, { name: 'Box', size: 100 }] } },
  { t: 'batches', id: 'b-p1', rec: { productId: 'p1', batch: 'C1', expiry: '2031-01-31', cost: 300, received: day.slice(0, 10) } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', batchId: 'b-p1', qty: 1000, type: 'Opening stock', date: day, branchId: 'main', user: 'Pia Admin' } },
  { t: 'customers', id: 'c1', rec: { name: 'Amina Sample', phone: '+256700000200', allergies: 'Penicillin' } },
  { t: 'suppliers', id: 's1', rec: { name: 'Nile Crescent Pharma' } },
  { t: 'purchases', id: 'g1', rec: { grn: 'GRN-0001', date: day.slice(0, 10), supplierId: 's1', supplier: 'Nile Crescent Pharma', invoice: 'INV-1', items: [{ productId: 'p1', name: 'Calmex', qty: 10, cost: 300 }], total: 8936353, paid: 0, payment: 'Credit', branchId: 'main', user: 'Pia Admin' } },
  ...Array.from({ length: 9 }, (_, i) => ({ t: 'products', id: 'q' + i, rec: { name: 'Zedoxil ' + (i + 1) + '0mg', form: 'Tablets', unit: 'Tablet', price: 100 * (i + 1), cost: 50, reorder: 0, category: i % 2 ? 'Allergy' : 'Chest' } })),
  ...Array.from({ length: 9 }, (_, i) => ({ t: 'batches', id: 'bq' + i, rec: { productId: 'q' + i, batch: 'Q' + i, expiry: '2031-01-31', cost: 50 } })),
  ...Array.from({ length: 9 }, (_, i) => ({ t: 'movements', id: 'mq' + i, rec: { productId: 'q' + i, batchId: 'bq' + i, qty: 500, type: 'Opening stock', date: day, branchId: 'main', user: 'Pia Admin' } })),
  ...Array.from({ length: 27 }, (_, i) => ({ t: 'sales', id: 'Z' + i, rec: { number: 'R-Z' + String(i).padStart(4, '0'), date: day, type: 'retail', branchId: 'main', items: [{ productId: 'q' + (i % 9), name: 'Zedoxil ' + (i % 9 + 1) + '0mg', qty: 1, price: 100 * (i % 9 + 1), cost: 50 }], subtotal: 100 * (i % 9 + 1), total: 100 * (i % 9 + 1), paid: 100 * (i % 9 + 1), payment: 'Cash', customerId: 'walk-in', customerName: 'Walk-in', cashier: 'Pia Admin' } })),
  ...[1, 2, 3].map((n) => ({ t: 'sales', id: 'S' + n, rec: { number: 'R-MU-00000' + n, date: day, type: 'retail', branchId: 'main', items: [{ productId: 'p1', name: 'Calmex', qty: 2, price: 500 }], subtotal: 1000, total: 1000, paid: 1000, payment: 'Cash', customerId: 'c1', customerName: 'Amina Sample', cashier: 'Pia Admin' } })),
] });
if (made.error) console.log('records: ' + made.error);

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', ...APP_ARGS, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1', '--no-proxy-server'] });
// the app talks to its live cloud: appmode answers those requests from the local one, and no other address can be reached
const p = await b.newPage(); await asDesktopApp(p, base);
await p.setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36');
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.evaluateOnNewDocument(() => { window.CapacitorCustomPlatform = { name: 'android', plugins: {} }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
await p.setViewport({ width: 360, height: 740, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('input[type=password]', { timeout: 30000 }); await wait(1800);
const where = await p.$('input[name=slug], input[placeholder*="citycare" i], input[placeholder*="address" i]'); if (where) await where.type(T.tenant.slug);
await p.type('input[autocomplete=username]', EMAIL); await p.type('input[type=password]', PW);
await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => /^Sign in$/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.topbar', { timeout: 30000 }).catch(async () => { check('signs in', false, await p.evaluate(() => document.body.innerText.slice(0, 300))); console.log(`${pass} passed, ${fail} failed`); process.exit(1); }); await wait(2500);
const press = (re, root = 'body') => p.evaluate((re, root) => { const r = [...document.querySelectorAll(root)].filter((x) => x.offsetWidth).at(-1); const e = r && [...r.querySelectorAll('button, a')].find((x) => x.offsetWidth && new RegExp(re, 'i').test((x.getAttribute('aria-label') || '') + '|' + x.textContent.trim())); e?.click(); return !!e; }, re, root);
for (let i = 0; i < 4; i++) { if (!(await press('^\\|?(Work here|Not now|Close|Skip|Later|Got it)|Main branch.*$', '.modal'))) break; await wait(700); }
const esc = async () => { for (let i = 0; i < 3; i++) { await p.keyboard.press('Escape'); await wait(120); } };
const go = async (to) => { await esc(); await p.evaluate((h) => { location.hash = '#' + h; window.scrollTo(0, 0); }, to); await p.waitForFunction((h) => document.querySelector('.content')?.dataset.page === h, { timeout: 15000 }, to).catch(() => {}); await wait(700); };
const box = (sel) => p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.offsetWidth); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, cut: e.scrollWidth > e.clientWidth + 1, text: e.textContent.trim().slice(0, 60), W: innerWidth, H: innerHeight }; }, sel);

const SHOTS = process.env.SHOTS; const shot = (n) => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
const swipe = async (sel, dx, dy = 0) => { const r = await box(sel); if (!r) return; const x = dx < 0 ? 300 : 60, y = Math.min(r.b - 8, Math.max(r.t + 12, 150)); await p.touchscreen.touchStart(x, y); for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(x + dx * i / 8, y + dy * i / 8); await wait(15); } if (Math.abs(dx) > 80) await shot('swipe-' + (await p.evaluate(() => location.hash.slice(2))) + (dx < 0 ? '-left' : '-right')); await p.touchscreen.touchEnd(); await wait(700); };
const title = () => p.evaluate(() => [...document.querySelectorAll('.modal')].filter((x) => x.offsetWidth).at(-1)?.querySelector('h2, h3')?.textContent || '');
const ROW = 'table.phone-rows tbody tr';

await go('/sales'); await wait(600);
await swipe(ROW, -40); check('a short swipe opens nothing', !(await title()), await title());
await swipe(ROW, -30, -160); check('a scroll opens nothing', !(await title()), await title());
await p.evaluate(() => window.scrollTo(0, 0)); await wait(300);
await swipe(ROW, -140); check('a sale swiped left keeps its own Print and Refund, and opens nothing', await p.evaluate(() => /Print.*Refund/.test(document.querySelector('tr[data-swiped] .swipe-acts')?.textContent || '')) && !(await title()), await title());
await p.touchscreen.tap(180, 354); await wait(300);
await swipe(ROW, 140); check('a sale swiped right opens it', /R-Z|Receipt|Sale/.test(await title()), await title()); await esc(); await wait(300);
check('the row is back in its place', await p.evaluate((s) => !document.querySelector(s).style.transform, ROW));
await go('/inventory'); await wait(500);
await swipe(ROW, -140); check('a medicine swiped left opens it to edit', /Edit/.test(await title()), await title()); await esc();
await go('/customers'); await wait(500);
await swipe(ROW, -140); check('a customer swiped left still shows Call and WhatsApp', await p.evaluate(() => /WhatsApp/.test(document.querySelector('tr[data-swiped] .swipe-acts')?.textContent || '')) && !(await title()));
await p.touchscreen.tap(180, 600); await wait(300);
await swipe(ROW, 140); check('a customer swiped right opens it to edit', /Edit customer/.test(await title()), await title()); await esc();

await go('/sales'); await p.evaluate(() => window.scrollTo(0, 900)); await wait(600);
const [bar, find] = [await box('.topbar'), await box('.page-head input.search, .page-head input[type=search]')];
check('the search box stays just under the top bar while the list scrolls', find && find.t >= bar.b - 1 && find.t < bar.b + 24, { bar, find }); await shot('search-stays');
await p.evaluate(() => { const i = document.querySelector('.page-head input.search'); i.focus(); }); await p.keyboard.type('R-Z0003'); await wait(700);
check('and finds from there', await p.evaluate((s) => document.querySelectorAll(s).length === 1 && /R-Z0003/.test(document.querySelector(s).textContent), ROW));

await go('/pos'); await wait(500); await shot('till');
const rows = await p.evaluate(() => { const v = [...document.querySelectorAll('.till-filters .chip')].filter((x) => x.offsetWidth); return { lines: new Set(v.map((x) => Math.round(x.getBoundingClientRect().top))).size, words: v.map((x) => x.textContent) }; });
check('the till: what to show and the categories are on one line', rows.lines === 1 && rows.words.includes('Allergy') && rows.words.includes('In stock'), rows);
const names = () => p.evaluate(() => [...document.querySelectorAll('.product-grid .product strong')].map((x) => x.textContent));
const all = (await names()).length; await press('^\\|?Allergy$', '.till-filters'); await wait(400); const some = (await names()).length; await press('^\\|?Allergy$', '.till-filters'); await wait(400);
check('a category filters, and a second press shows all again', some === 4 && (await names()).length === all && all === 10, { all, some });
await p.evaluate(() => window.scrollTo(0, 600)); await wait(500); const sr = await box('.pos-products .search-row'); check('the till: its search stays in view', sr && sr.t >= 0 && sr.t < 90, sr);

await go('/reports'); await wait(600);
await p.evaluate(() => [...document.querySelectorAll('.report-nav [role=tab], .report-nav button')].find((x) => /Sales by product/i.test(x.textContent))?.click()); await wait(700);
if (!(await box('.brief'))) { await p.evaluate(() => document.querySelector('.range-btn')?.click()); await wait(400); await press('7 days|This month|30 days', 'body'); await wait(900); }
const brief = await p.evaluate(() => ({ n: document.querySelectorAll('.brief li').length, first: document.querySelector('.brief li')?.textContent, table: !!document.querySelector('.content table')?.offsetWidth })); if (SHOTS) { await p.evaluate(() => document.querySelector('.brief').scrollIntoView({ block: 'center' })); await wait(300); await shot('report'); }
check('a long report starts as five rows, its table folded', brief.n === 5 && !brief.table, brief);
// the app gives a PDF to Android's storage, which here is the browser's own store: read what was written there
const pdf = await p.evaluate(async () => {
  let out = ''; const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (v, ...a) { if (/\.pdf$/.test(v?.path || '')) out = v.content; return put.call(this, v, ...a); };
  document.querySelector('.page-head .export-btn').click(); await new Promise((r) => setTimeout(r, 300));
  [...document.querySelectorAll('.export-drop button')].find((x) => x.offsetWidth && /PDF/.test(x.textContent)).click();
  for (let i = 0; i < 80 && !out; i++) await new Promise((r) => setTimeout(r, 100));
  IDBObjectStore.prototype.put = put;
  const t = out && atob(out); return `${t.length}:` + [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => t.includes('Zedoxil ' + n + '0mg')).length;
});
check('the PDF has every row while the table is folded', / *:9$/.test(pdf), pdf); await esc();
await press('Show the full table', '.content'); await wait(500);
check('one tap shows the whole table', await p.evaluate(() => { const t = document.querySelector('.content table'); return !!t?.offsetWidth && t.querySelectorAll('tbody tr').length >= 9; })); await press('Show the short list', '.content'); await wait(300);

await go('/'); await press('^\\|?More', '.bottom-nav'); await wait(500); check('More leads to choosing the buttons at the bottom', await press('Choose the buttons', '.mega-sheet')); await wait(1200);
const pick = await box('.bar-pick'); check('and shows the choice', pick && pick.t < pick.H && pick.b > 0, pick); await shot('buttons');
await p.select('.bar-pick select[data-slot="0"]', '/reports'); await wait(300); await p.select('.bar-pick select[data-slot="1"]', '/customers'); await wait(4500);
check('the bar changes at once', /Reports.*Clients/.test(await p.evaluate(() => document.querySelector('.bottom-nav').innerText.replace(/\n/g, ' '))), await p.evaluate(() => document.querySelector('.bottom-nav').innerText));
const token = (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PW, tenant: T.tenant.slug }) }).then((r) => r.json())).token;
const prefs = async () => (await fetch(base + '/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ v: 2, deviceId: 'other-phone', since: 0, changes: [] }) }).then((r) => r.json())).changes.find((c) => c.t === 'prefs')?.rec;
let kept; for (let i = 0; i < 20 && !kept?.bottomBar; i++) { kept = await prefs(); if (!kept?.bottomBar) await wait(500); }
check('the choice is kept with the person, for their other phones', JSON.stringify(kept?.bottomBar?.slice(0, 2)) === '["/reports","/customers"]', kept);
check('no script errors', !errors.length, errors);
await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
