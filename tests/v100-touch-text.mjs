// Bigger targets and larger text (1.42, review items 4 and 5), on a phone with a touch screen (fictional pharmacy):
// every button, link, field and table row that can be tapped is at least 44 px tall; a line's quantity changes with
// - and + buttons and a number keypad, never with the mouse wheel; content text is at least 14 px and help text at
// least 13 px (only tags, badges and key labels are smaller). Pages: Dashboard, the till with a sale, Inventory, Sales.
//   node v100-touch-text.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 600) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

for (const x of (await owner('/tenants')).tenants || []) if (x.name === 'Touch Sample Pharmacy') await owner('/tenants/' + x.id + '/delete', { confirm: x.slug });
const T = await owner('/tenants', { name: 'Touch Sample Pharmacy', admin: { name: 'Tina Admin', email: 'tina@test.rx', password: 'tina-pass-1234' } });
const tid = T.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false, weather: false, promos: false } });
const day = new Date(Date.now() - 86400000).toISOString();
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'tt-a', rec: { name: 'Calmex 500mg Tabs', generic: 'Calmex', form: 'Tablets', unit: 'Tablet', barcode: '7110001', price: 500, cost: 300, reorder: 0 } },
  { t: 'batches', id: 'tt-ba', rec: { productId: 'tt-a', batch: 'C1', expiry: '2029-01-31', cost: 300, received: day.slice(0, 10) } },
  { t: 'movements', id: 'tt-ma', rec: { productId: 'tt-a', batchId: 'tt-ba', qty: 100, type: 'Opening stock', date: day, branchId: 'main', user: 'Tina Admin' } },
  { t: 'sales', id: 'R-T1', rec: { number: 'R-T1', date: day, type: 'retail', branchId: 'main', items: [{ productId: 'tt-a', name: 'Calmex 500mg Tabs', qty: 2, price: 500 }], subtotal: 1000, discount: 0, tax: 0, total: 1000, paid: 1000, payment: 'Cash', cashier: 'Tina Admin', status: 'completed' } },
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await (await b.createBrowserContext()).newPage();
await p.emulate({ viewport: { width: 400, height: 860, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36' });
await p.goto(base + '/' + T.tenant.slug, { waitUntil: 'networkidle2' });
await p.waitForSelector('input[type=password]');
await p.evaluate(() => { const set = (sel, v) => { const i = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); }; set('input[autocomplete=username]', 'tina@test.rx'); set('input[type=password]', 'tina-pass-1234'); });
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.content', { timeout: 30000 }); await wait(2500);
await p.evaluate(() => document.querySelectorAll('.modal-bg .modal button').forEach((x) => /Not now|Close|Skip|Later|Got it/i.test(x.textContent) && x.click())); await wait(300);

// what a page shows that is too small: tap targets under 44 px, text under its minimum
const audit = () => p.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight * 3 && r.right > 0 && r.left < innerWidth && !e.closest('.sidebar:not(.open), .drawer-closed, [inert]'); };
  const name = (e) => (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + (e.getAttribute('aria-label') ? `[${e.getAttribute('aria-label')}]` : '') + ' "' + (e.innerText || e.value || '').trim().slice(0, 18) + '"');
  const small = [];
  for (const e of document.querySelectorAll('button, a[href], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=option]')) {
    if (!vis(e) || e.closest('.sr-only, [aria-hidden=true], .kbd, kbd, .cust-badge, .tag, .badge, .pill')) continue;
    const r = e.getBoundingClientRect();
    if (r.height < 43.5 && !e.closest('p, li > p, .prose')) small.push(name(e) + ' ' + Math.round(r.height));
  }
  const tiny = [];
  const TAG = '.badge, .tag, .pill, .chip-count, kbd, .kbd, .kbd-mini, .kbd-sub, .count, .dot, .cust-badge, .bell-sub, sup, .line-num, .nav-count, .menu-count, .status-pill, .unit-tag, .avatar, .fefo-pill, .safety-badge, .pay-chip, .stock-tag, .micro';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const e = n.parentElement; if (!e || seen.has(e) || !n.textContent.trim() || !vis(e)) continue; seen.add(e);
    if (e.closest(TAG + ', svg, .sr-only, [aria-hidden=true], .chart, .spark')) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    const help = !!e.closest('small, .small, .muted, .hint, .help, .sub, figcaption, .caption, label > span, th');
    if (fs > 0 && fs < (help ? 12.95 : 13.95)) tiny.push(name(e) + ' ' + fs);
  }
  return { small, tiny };
});
const pages = [['dashboard', '#/'], ['till', '#/pos'], ['inventory', '#/inventory'], ['sales', '#/sales']];
for (const [label, hash] of pages) {
  await p.evaluate((h) => { location.hash = h; }, hash); await wait(1800);
  if (label === 'till') { await p.focus('.pos-products input.search'); await p.keyboard.type('7110001'); await p.keyboard.press('Enter'); await wait(600); }
  const a = await audit();
  fs.writeFileSync(path.join(out, label + '.json'), JSON.stringify({ small: [...new Set(a.small)], tiny: [...new Set(a.tiny)] }, null, 1));
  await p.screenshot({ path: path.join(out, label + '.png') });
  check(`${label}: every tap target is at least 44 px tall`, !a.small.length, a.small.length + ': ' + [...new Set(a.small)].slice(0, 25).join(' | '));
  check(`${label}: text is at least 14 px (help text 13 px)`, !a.tiny.length, a.tiny.length + ': ' + [...new Set(a.tiny)].slice(0, 25).join(' | '));
  if (label === 'till') {
    const q = await p.evaluate(() => { const l = document.querySelector('.cart-line'); const i = l?.querySelector('input[aria-label="Quantity"]'); return { minus: !!l?.querySelector('button[aria-label="Less"]'), plus: !!l?.querySelector('button[aria-label="More"]'), mode: i?.getAttribute('inputmode'), type: i?.type, qty: i?.value }; });
    check('the till: each line has - and + buttons and a number keypad for its quantity', q.minus && q.plus && q.mode === 'numeric' && q.type === 'text', JSON.stringify(q));
    if (!q.plus) continue;
    await p.evaluate(() => document.querySelector('.cart-line button[aria-label="More"]').click()); await wait(300);
    check('…+ adds one', await p.evaluate(() => document.querySelector('.cart-line input[aria-label="Quantity"]').value) === '2');
    await p.evaluate(() => document.querySelector('.cart-line button[aria-label="Less"]').click()); await wait(300);
    check('…- takes one off', await p.evaluate(() => document.querySelector('.cart-line input[aria-label="Quantity"]').value) === '1');
    // the mouse wheel over the quantity never changes it
    await p.focus('.cart-line input[aria-label="Quantity"]');
    const box = await (await p.$('.cart-line input[aria-label="Quantity"]')).boundingBox();
    await p.mouse.move(box.x + 5, box.y + 5); await p.mouse.wheel({ deltaY: -300 }); await wait(300);
    check('…and the mouse wheel never changes it', await p.evaluate(() => document.querySelector('.cart-line input[aria-label="Quantity"]').value) === '1');
  }
}
await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: T.tenant.slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
