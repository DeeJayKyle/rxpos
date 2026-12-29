// The RxPOS look as the default (12 Dec 2026, the owner's choice): the website's dashboard colours on Light, a simple
// side menu an administrator can tidy (Settings → Menu), and the other themes back as options the owner turns on in
// the owner console. Saves a PC dashboard and a phone till to <outDir> for the owner. Fictional data only.
//   node v101-default-look.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out = '.output/v101'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const until = async (p, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(250); } return false; };
const iso = (n) => new Date(Date.now() - n * 864e5).toISOString();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

const T = await owner('/tenants', { name: 'Kampala Road Pharmacy', admin: { name: 'Amina Nakato', email: 'amina@look101.rx', password: 'amina-pass-123' } });
const tid = T.tenant.id, slug = T.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false, weather: false, promos: false } });
const meds = [['Amoxicillin 500mg Capsules', 500, 300, 140], ['Paracetamol 500mg', 100, 40, 900], ['Artemether/Lumefantrine 80/480mg', 18000, 13000, 12], ['ORS sachet', 500, 300, 400]];
const recs = [{ t: 'settings', id: 'settings', rec: { name: 'Kampala Road Pharmacy', quietFrom: 0, quietTo: 0 } }];
meds.forEach(([name, price, cost, qty], i) => {
  recs.push({ t: 'products', id: 'p' + i, rec: { name, generic: name.split(' ')[0], form: 'Tablets', price, cost, reorder: 20, unit: 'Unit' } });
  recs.push({ t: 'batches', id: 'b' + i, rec: { productId: 'p' + i, batch: 'B-' + (1000 + i), expiry: day(i === 2 ? 30 : 400), cost } });
  recs.push({ t: 'movements', id: 'm' + i, rec: { productId: 'p' + i, qty, type: 'Opening stock', batchId: 'b' + i, branchId: 'main', date: iso(30) } });
});
for (let i = 0; i < 10; i++) {
  const [name, price, cost] = meds[i % 4];
  recs.push({ t: 'sales', id: 's' + i, rec: { number: 'R' + (200 + i), date: iso(i * 0.7 + 0.05), type: 'retail', branchId: 'main', items: [{ id: 'p' + (i % 4), name, qty: 3, price, cost, alloc: [] }], subtotal: price * 3, discount: 0, tax: 0, total: price * 3, payment: 'Cash', paid: price * 3, customerId: 'walk-in', customerName: 'Walk-in Customer', cashier: 'Amina Nakato', status: 'completed' } });
}
await owner('/tenants/' + tid + '/records', { records: recs });
// a list saved before 1.42 that still names a retired theme: it stays retired (Clinic only)
let j = await owner('/tenants/' + tid, { branding: { themes: ['mint-teal', 'navy-teal', 'high-contrast', 'sage'] } });
check('an owner list without the new marker is stored as before', j.tenant?.branding?.themes?.length === 4 && !j.tenant.branding.themesV, JSON.stringify(j.tenant?.branding || j.error));

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await (await b.createBrowserContext()).newPage();
await p.setViewport({ width: 1440, height: 900 });
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(300);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'settings']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'amina@look101.rx'); await p.type('input[type=password]', 'amina-pass-123');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
await wait(800);

// the default look: Light in the website's colours, the Clinic surface
const look = await p.evaluate(() => { const r = document.documentElement, cs = getComputedStyle(r); return { palette: r.dataset.palette, surface: r.dataset.surface, primary: cs.getPropertyValue('--primary').trim(), sidebar: cs.getPropertyValue('--sidebar').trim(), menu: getComputedStyle(document.querySelector('.sidebar')).backgroundImage }; });
check('a new device opens on Light (the RxPOS look) with the Clinic style', look.palette === 'mint-teal' && look.surface === 'clinic', JSON.stringify(look));
check('…in the website\'s colours: teal #0d7f74, a deep teal menu #0b2a2c', look.primary === '#0d7f74' && look.sidebar === '#0b2a2c', JSON.stringify(look));
check('…the menu is flat (one colour)', /rgb\(11, 42, 44\).*rgb\(11, 42, 44\)/.test(look.menu), look.menu);

await p.screenshot({ path: path.join(out, 'pc-dashboard.png'), fullPage: true });

// the simple menu: one list, no headings, no key chips
const menu = await p.evaluate(() => ({ simple: document.querySelector('.shell').classList.contains('menu-simple'), headings: [...document.querySelectorAll('.sidebar .nav-group:not(.nav-quick) .nav-title-row')].filter((x) => x.offsetParent).length,
  chips: [...document.querySelectorAll('.sidebar nav a kbd')].filter((x) => x.offsetParent).length, links: [...document.querySelectorAll('.sidebar nav a')].filter((x) => x.offsetParent && !x.hidden).map((x) => x.getAttribute('href')) }));
check('the side menu is simple: nothing folds, no key chips', menu.simple && menu.headings === 0 && menu.chips === 0, JSON.stringify(menu));
const parts = await p.evaluate(() => ({ heads: [...document.querySelectorAll('.nav-head')].filter((x) => x.offsetParent).map((x) => x.textContent).join(), foot: [...document.querySelectorAll('.side-foot a')].map((x) => x.querySelector('.grow').textContent).join(), names: [...document.querySelectorAll('.sidebar nav:not(.side-foot) a .grow')].map((x) => x.textContent), low: Math.round(document.querySelector('.side-foot').getBoundingClientRect().bottom), h: innerHeight }));
check('…small headings that are always open; Buying and Money are one entry each', parts.heads === 'Sell,Stock,People,Office' && ['Buying', 'Money', 'Reports', 'Sales History'].every((n) => parts.names.includes(n)) && !['Suppliers', 'Add Stock', 'Expenses', 'Settings', 'Branches'].some((n) => parts.names.includes(n)), JSON.stringify(parts));
check('…Settings, This Device and Get help stay in view at the foot', parts.foot === 'Settings,This Device,Get help' && parts.low <= parts.h, JSON.stringify(parts));
check('…and every page of the everyday menu shows (none folded away)', ['/pos', '/inventory', '/customers', '/add-stock', '/settings'].every((h) => menu.links.some((l) => l.endsWith(h))), menu.links.join(' '));

// the theme menu: Clinic only, as the old list's retired theme stays retired
const themesOf = async () => { await p.click('button[aria-label=Theme]'); await wait(300); const l = await p.evaluate(() => [...document.querySelectorAll('.theme-menu .theme-item')].map((x) => x.textContent.split('·')[0].trim())); if (await p.$('.theme-menu')) await p.click('button[aria-label=Theme]'); await wait(200); return l; };
let list = await themesOf();
check('the palette offers the RxPOS look only (Light, Dark, High contrast) when the owner hasn\'t turned on more', JSON.stringify(list) === JSON.stringify(['Light', 'Dark', 'High contrast']), JSON.stringify(list));

// Settings → Menu: hide Get help, then have the headings fold
await p.evaluate(() => { location.hash = '#/settings'; }); await wait(1200);
await p.evaluate(() => [...document.querySelectorAll('.settings-side button, .settings-side [role=button], .settings-side a')].find((x) => /^Menu/.test(x.innerText.trim()))?.click()); await wait(600);
check('Settings has a Menu section listing the pages by heading', await p.evaluate(() => !!document.querySelector('form[data-setting=menu]') && document.querySelectorAll('.menu-pick-group').length >= 5));
await p.evaluate(() => { const l = [...document.querySelectorAll('.menu-pick label')].find((x) => x.innerText.trim() === 'Get help'); l?.querySelector('input').click(); });
await p.evaluate(() => document.querySelector('form[data-setting=menu] .btn.primary').click()); await wait(1200);
check('an administrator hides a page: it leaves the menu', await until(p, () => ![...document.querySelectorAll('.sidebar nav a')].some((x) => x.getAttribute('href')?.endsWith('/help')), 5000));
await p.evaluate(() => { location.hash = '#/help'; }); await wait(1200);
check('…but it still opens, and shows in the menu while it is open', await p.evaluate(() => !!document.querySelector('.page') && [...document.querySelectorAll('.sidebar nav a')].some((x) => x.getAttribute('href')?.endsWith('/help'))));
await p.evaluate(() => { location.hash = '#/settings'; }); await wait(1000);
await p.evaluate(() => [...document.querySelectorAll('.settings-side button, .settings-side [role=button], .settings-side a')].find((x) => /^Menu/.test(x.innerText.trim()))?.click()); await wait(600);
await p.evaluate(() => { document.querySelector('form[data-setting=menu] .field.check input').click(); });
await p.evaluate(() => document.querySelector('form[data-setting=menu] .btn.primary').click()); await wait(1200);
check('…and can have the headings fold', await p.evaluate(() => !document.querySelector('.shell').classList.contains('menu-simple') && [...document.querySelectorAll('.sidebar .nav-title-row')].some((x) => x.offsetParent)));

// the owner turns on more themes (the new list carries themesV 2): they join the palette
j = await owner('/tenants/' + tid, { branding: { themes: ['mint-teal', 'navy-teal', 'high-contrast', 'sage', 'pharmacy-blue'], themesV: 2 } });
check('the owner console saves a list with the extra themes', j.tenant?.branding?.themesV === 2 && j.tenant.branding.themes.includes('sage'), JSON.stringify(j.tenant?.branding || j.error));
await p.evaluate(() => { location.hash = '#/'; }); await p.reload({ waitUntil: 'networkidle2' });
await p.waitForSelector('.sidebar', { timeout: 20000 });
for (let i = 0; i < 30 && !(list = await themesOf()).includes('Sage'); i++) await wait(1000); // the licence arrives with the next sync
check('…staff then see them in the palette, by colour family', ['Light', 'Dark', 'High contrast', 'Pharmacy Blue', 'Sage'].every((n) => list.includes(n)) && list.length === 5, JSON.stringify(list));
check('…and the device stays on Light until someone picks another', await p.evaluate(() => document.documentElement.dataset.palette === 'mint-teal'));

// the phone till, for the owner's look at it
const ph = await (await b.createBrowserContext()).newPage();
await ph.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await ph.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(300);
await ph.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'settings']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await ph.type('input[autocomplete=username]', 'amina@look101.rx'); await ph.type('input[type=password]', 'amina-pass-123');
await ph.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await ph.waitForSelector('.main', { timeout: 20000 }); await wait(2500);
await ph.screenshot({ path: path.join(out, 'phone-dashboard.png') });
await ph.evaluate(() => { location.hash = '#/pos'; }); await wait(1500);
const box = await ph.$('.pos input[type=search], .pos input[placeholder*=earch]');
if (box) { await box.type('Amox'); await wait(700); await ph.keyboard.press('Enter'); await wait(600); }
await ph.screenshot({ path: path.join(out, 'phone-till.png') });
check('the phone till opens in the same look', await ph.evaluate(() => document.documentElement.dataset.palette === 'mint-teal' && !!document.querySelector('.pos')));

check('no script errors', errors.length === 0, errors.join(' | '));
await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
