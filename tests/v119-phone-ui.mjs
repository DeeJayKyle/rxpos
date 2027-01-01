// The phone screens (1.61), as the Android app on a small phone: the page's name and the branch in the top bar, the menu
// fixed at the bottom, lists as cards without overlaps, a sale's line with price and total apart, pop-ups and the bell
// inside the screen, a question's main button readable; also with large text, and Back and whole words on a tablet.
//   node v119-phone-ui.mjs <base> <ownerKey>          Fictional data only.
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { asDesktopApp, APP_ARGS } from './appmode.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + JSON.stringify(x).slice(0, 400) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const PW = 'made-up-pass-1', N = String(Date.now() % 1e6), EMAIL = `pia${N}@phone.rx`;
const T = await owner('/tenants', { name: 'Phone Screens ' + N, admin: { name: 'Pia Admin', email: EMAIL, password: PW } });
const key = '/tenants/' + T.tenant.id, day = new Date(Date.now() - 86400000).toISOString();
await owner(key, { features: { ...T.tenant.features, catalog: false, weather: false, promos: false } });
await owner(key + '/branches', { branch: { id: 'b2', name: 'Lake Road' } });
const made = await owner(key + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Phone Screens Pharmacy', quietFrom: 0, quietTo: 0 } },
  { t: 'products', id: 'p1', rec: { name: 'Calmex Extra Strength 500mg Tabs', generic: 'calmexol', form: 'Tablets', unit: 'Tablet', price: 500, cost: 300, reorder: 0, rx: true, packs: [{ name: 'Strip', size: 10 }, { name: 'Box', size: 100 }] } },
  { t: 'batches', id: 'b-p1', rec: { productId: 'p1', batch: 'C1', expiry: '2031-01-31', cost: 300, received: day.slice(0, 10) } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', batchId: 'b-p1', qty: 1000, type: 'Opening stock', date: day, branchId: 'main', user: 'Pia Admin' } },
  { t: 'customers', id: 'c1', rec: { name: 'Amina Sample', phone: '+256700000200', allergies: 'Penicillin' } },
  { t: 'suppliers', id: 's1', rec: { name: 'Nile Crescent Pharma' } },
  { t: 'purchases', id: 'g1', rec: { grn: 'GRN-0001', date: day.slice(0, 10), supplierId: 's1', supplier: 'Nile Crescent Pharma', invoice: 'INV-1', items: [{ productId: 'p1', name: 'Calmex', qty: 10, cost: 300 }], total: 8936353, paid: 0, payment: 'Credit', branchId: 'main', user: 'Pia Admin' } },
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
/** things in a list's cards that lie over one another, or outside the card */
const overlaps = () => p.evaluate(() => { const bad = []; for (const tr of [...document.querySelectorAll('table.phone-rows tbody tr')].slice(0, 6)) { const C = tr.getBoundingClientRect(); const L = [...tr.children].filter((d) => d.offsetWidth && d.textContent.trim()).map((d) => { const g = document.createRange(); g.selectNodeContents(d); return [d.dataset.label || d.className, g.getBoundingClientRect()]; }); L.forEach(([n, r], i) => { if (r.right > C.right + 2) bad.push(n + ' outside'); L.slice(i + 1).forEach(([m, q]) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) bad.push(n + ' over ' + m); }); }); } return bad; });

const frame = async (label) => {
  const [title, nav, acct] = [await box('.topbar .pro-title strong, .topbar .pro-title b'), await box('.bottom-nav'), await box('.topbar .avatar, .topbar .acct-btn, .topbar .user-btn')];
  check(`${label}: the bottom menu is fixed at the bottom, as wide as the screen`, nav && nav.l <= 1 && nav.r >= nav.W - 1 && nav.b >= nav.H - 1 && nav.b <= nav.H + 1, nav);
  check(`${label}: the account button is on the screen`, !acct || acct.r <= acct.W + 1, acct);
  check(`${label}: nothing is wider than the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  return title;
};
await go('/');
const t0 = await frame('dashboard');
check('the top bar shows the page\'s whole name', t0 && !t0.cut && /Dashboard/.test(t0.text), t0);
check('the branch stands under it, and a press offers the other branch', (await press('Main branch', '.topbar')) && (await wait(600), /Lake Road/.test((await box('.modal'))?.text + (await p.evaluate(() => document.querySelector('.modal')?.innerText || '')))));
await esc();
await p.evaluate(() => document.querySelector('.bell-wrap button, .topbar button[aria-label*=otification], .topbar button[aria-label*=ttention]')?.click()); await wait(500);
const bell = await box('.bell-menu'); check('the bell\'s list is inside the screen', bell && bell.l >= 0 && bell.r <= bell.W, bell); await esc();

for (const [name, to] of [['Sales History', '/sales'], ['Medicines', '/inventory'], ['Customers', '/customers'], ['Purchase History', '/purchases'], ['Stock Card', '/stock-card'], ['Cash Book', '/cash-book']]) {
  await go(to); const o = await overlaps(); const n = await p.evaluate(() => document.querySelectorAll('table.phone-rows tbody tr').length);
  check(`${name}: cards, nothing over anything else`, n > 0 && !o.length, { n, o });
}

await go('/pos');
await p.evaluate(() => document.querySelector('.product-grid .product')?.click()); await wait(700);
await p.evaluate(() => document.querySelector('.sheet-open')?.click()); await wait(800);
const [price, total] = [await box('.cart-line .price-input'), await box('.cart-line .line-total')];
check('a sale\'s line: the total is not over the price box', price && total && (total.l >= price.r || total.t >= price.b - 1), { price, total });
await press('^\\|?Charge', '.pos-cart'); await wait(1200);
const yes = await p.evaluate(() => { const e = [...document.querySelectorAll('.modal.dialog .btn.primary')].at(-1); if (!e) return null; const c = getComputedStyle(e); return { text: e.textContent, bg: c.backgroundColor, color: c.color }; });
check('a question\'s main button has a colour behind its words', yes && !/rgba\(0, 0, 0, 0\)|transparent/.test(yes.bg) && yes.bg !== yes.color, yes);
await esc();

await go('/inventory'); await press('units', '.content'); await wait(800);
const units = await p.evaluate(() => { const m = [...document.querySelectorAll('.modal')].at(-1); return m && { wide: m.scrollWidth - m.clientWidth, fields: [...m.querySelectorAll('.units-table input')].every((i) => i.getBoundingClientRect().right <= innerWidth), n: m.querySelectorAll('.units-table input').length }; });
check('Selling units fits the screen without sliding', units && units.wide <= 2 && units.fields && units.n > 2, units); await esc();

await p.evaluate(() => { document.documentElement.style.zoom = 1.3; }); await go('/sales'); await frame('text at 130%');
await p.evaluate(() => { document.documentElement.style.zoom = ''; });
await p.setViewport({ width: 800, height: 1180, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await go('/sales');
const [back, find] = [await box('.topbar .back-btn'), await box('.topbar .search-trigger, .topbar .omni, .topbar [class*=search]')];
check('tablet: Back is not under the search box', back && !back.cut && (!find || find.l >= back.r - 1), { back, find });
const view = await box('table.phone-rows td.actions .btn'); check('tablet: a sale\'s View button is in view', view && view.r <= view.W, view);
check('no script errors', !errors.length, errors);
await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
