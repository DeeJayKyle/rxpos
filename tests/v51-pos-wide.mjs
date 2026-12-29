// The till on a wide screen (fictional pharmacy), still two sides: client strip over the medicines (debounced search, loyalty / balance
// badges), quick actions, the sale as a ledger with totals and Charge at the bottom right; everything already on the
// till is still there. Below 1280px the till looks as before.
//   node v51-pos-wide.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 240) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

for (const x of (await owner('/tenants')).tenants || []) if (x.name === 'Wide Till Sample Pharmacy') await owner('/tenants/' + x.id + '/delete', { confirm: x.slug });
const T = await owner('/tenants', { name: 'Wide Till Sample Pharmacy', admin: { name: 'Wren Admin', email: 'wren@test.rx', password: 'wren-pass-1234' } });
const tid = T.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false, weather: false, promos: false } });
const day = new Date(Date.now() - 86400000).toISOString();
const sale = (id, cust, total, paid) => ({ t: 'sales', id, rec: { number: id, date: day, type: 'retail', branchId: 'main', items: [], subtotal: total, discount: 0, tax: 0, total, paid, payment: 'Cash', customerId: cust, customerName: cust, cashier: 'Wren Admin', status: 'completed' } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'wt-a', rec: { name: 'Calmex 500mg Tabs', generic: 'Calmex', form: 'Tablets', unit: 'Tablet', barcode: '7010001', price: 500, cost: 300, reorder: 0 } },
  { t: 'products', id: 'wt-b', rec: { name: 'Zinco Syrup 100ml', generic: 'Zinco', form: 'Syrups', unit: 'Bottle', barcode: '7010002', price: 6000, cost: 4000, reorder: 0 } },
  { t: 'batches', id: 'wt-ba', rec: { productId: 'wt-a', batch: 'C1', expiry: '2029-01-31', cost: 300, received: day.slice(0, 10) } },
  { t: 'batches', id: 'wt-bb', rec: { productId: 'wt-b', batch: 'Z1', expiry: '2029-01-31', cost: 4000, received: day.slice(0, 10) } },
  { t: 'movements', id: 'wt-ma', rec: { productId: 'wt-a', batchId: 'wt-ba', qty: 100, type: 'Opening stock', date: day, branchId: 'main', user: 'Wren Admin' } },
  { t: 'movements', id: 'wt-mb', rec: { productId: 'wt-b', batchId: 'wt-bb', qty: 20, type: 'Opening stock', date: day, branchId: 'main', user: 'Wren Admin' } },
  ...['Amox', 'Brufen', 'Cetrix', 'Dexa', 'Eno', 'Flagyl', 'Gaviscon', 'Hydro'].flatMap((n, i) => [
    { t: 'products', id: 'wt-x' + i, rec: { name: n + ' Sample ' + (i + 1), generic: n, form: 'Tablets', unit: 'Tablet', barcode: '70200' + (10 + i), price: 1000 + i * 100, cost: 500, reorder: 0 } },
    { t: 'batches', id: 'wt-xb' + i, rec: { productId: 'wt-x' + i, batch: 'X' + i, expiry: '2029-01-31', cost: 500, received: day.slice(0, 10) } },
    { t: 'movements', id: 'wt-xm' + i, rec: { productId: 'wt-x' + i, batchId: 'wt-xb' + i, qty: 50, type: 'Opening stock', date: day, branchId: 'main', user: 'Wren Admin' } }]),
  { t: 'customers', id: 'wt-c1', rec: { name: 'Grace Sample', phone: '0700111222', allergies: '' } },
  { t: 'customers', id: 'wt-c2', rec: { name: 'Henry Example', phone: '0700333444', allergies: '' } },
  ...[1, 2, 3, 4, 5].map((i) => sale('R-L' + i, 'wt-c1', 1000, 1000)),
  sale('R-C1', 'wt-c2', 8000, 3000),
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: 1440, height: 900 });
await p.goto(base + '/' + T.tenant.slug, { waitUntil: 'networkidle2' });
await p.waitForSelector('input[type=password]');
await p.evaluate(() => { const set = (sel, v) => { const i = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); }; set('input[autocomplete=username]', 'wren@test.rx'); set('input[type=password]', 'wren-pass-1234'); });
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 30000 }); await wait(2500);
await p.evaluate(() => { location.hash = '#/pos'; }); await wait(1800);

const cols = await p.evaluate(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(); const a = r('.pos-side'), m = r('.pos-products'), c = r('.pos-cart'); return a && m && c ? { two: getComputedStyle(document.querySelector('.pos')).gridTemplateColumns.split(' ').length === 2, sideAbove: a.bottom <= m.top + 1 && Math.abs(a.left - m.left) < 2, cartRight: c.left > m.right } : null; });
check('two sides at 1440px: client & quick actions over the medicines | the sale', cols && cols.two && cols.sideAbove && cols.cartRight, JSON.stringify(cols));
// 1.54: the till starts plain; More brings the rest, and is remembered on the device
const payRow = () => p.evaluate(() => [...document.querySelectorAll('.pay-row button')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join('|'));
const plain = await payRow();
check('the plain till: More, Hold and Charge only', /^More\|Hold\|Charge/.test(plain) && !/Proforma|Split/.test(plain), plain);
await p.evaluate(() => document.querySelector('.till-more').click()); await wait(300);
check('More is remembered on this device', await p.evaluate(() => JSON.parse(localStorage.getItem('rxpos-device') || '{}').tillMore === true && document.querySelector('.till-more').getAttribute('aria-expanded') === 'true'));
check('nothing already on the till is gone: search, filters, medicines, client box, payment methods, Proforma, Hold, Charge', await p.evaluate(() => !!document.querySelector('.pos-products input') && !!document.querySelector('.chips-row') && document.querySelectorAll('.product').length === 10 && !!document.querySelector('.pos-cart select[aria-label="Client"]') && !!document.querySelector('.pay-methods') && [...document.querySelectorAll('.pos-cart button')].some((x) => /Proforma/.test(x.textContent)) && [...document.querySelectorAll('.pos-cart button')].some((x) => /^Hold/.test(x.textContent.trim())) && [...document.querySelectorAll('.pos-cart button')].some((x) => /^Charge/.test(x.textContent.trim()))));
check('the medicine search still has the cursor (barcode scanners type there)', await p.evaluate(() => document.activeElement === document.querySelector('.pos-products input')));
check('walk-in shows the neutral "standard" badge', await p.evaluate(() => document.querySelector('.cust-badge')?.className.includes('cust-std')));

// client search: Alt+C, debounced
await p.keyboard.down('Alt'); await p.keyboard.press('c'); await p.keyboard.up('Alt'); await wait(100);
check('Alt+C puts the cursor in "Find client"', await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Find client'));
await p.keyboard.type('grace');
const early = await p.evaluate(() => document.querySelectorAll('.pos-client-list button').length);
await wait(350);
const late = await p.evaluate(() => [...document.querySelectorAll('.pos-client-list button')].map((x) => x.innerText.replace(/\s+/g, ' ')));
check('the search waits for typing to pause (150 ms), then lists the client', early === 0 && late.length === 1 && /Grace Sample/.test(late[0]), `${early} → ${late.join(' / ')}`);
await p.keyboard.press('Enter'); await wait(300);
check('Enter picks her: the client box on the sale shows her too', await p.evaluate(() => document.querySelector('.pos-cart select[aria-label="Client"]').value === 'wt-c1'));
check('5 sales: the "Loyalty member" badge, in the theme\'s brand colour (two colours, 17 Nov 2026)', await p.evaluate(() => { const x = document.querySelector('.cust-badge.cust-loyal'); const r = getComputedStyle(document.documentElement); const tmp = document.createElement('i'); tmp.style.color = r.getPropertyValue('--primary-ink').trim(); document.body.append(tmp); const ink = getComputedStyle(tmp).color; tmp.remove(); return !!x && /Loyalty member · 5 visits/.test(x.textContent) && getComputedStyle(x).color === ink; }));
check('…and the cursor goes back to the medicine search', await p.evaluate(() => document.activeElement === document.querySelector('.pos-products input')));
await p.click('.pos-client-find input'); await p.keyboard.type('0700333'); await wait(350); await p.keyboard.press('Enter'); await wait(300);
check('a phone number finds a client; one owing 5,000 gets the "Balance due" badge, in the theme\'s warning shade', await p.evaluate(() => { const x = document.querySelector('.cust-badge.cust-credit'); const tmp = document.createElement('i'); tmp.style.color = getComputedStyle(document.documentElement).getPropertyValue('--warn').trim(); document.body.append(tmp); const warn = getComputedStyle(tmp).color; tmp.remove(); return !!x && /Balance due.*5,000/.test(x.textContent) && getComputedStyle(x).color === warn; }));

// the sale as a ledger
for (const code of ['7010001', '7010002']) { await p.focus('.pos-products input.search'); await p.keyboard.type(code); await p.keyboard.press('Enter'); await wait(400); }
await p.click('.cart-line:first-child button[aria-label="More"]'); await wait(200);
await p.setViewport({ width: 1280, height: 800 }); await wait(300); await p.screenshot({ path: path.join(out, 'pos-1280-sale.png') }); await p.setViewport({ width: 1440, height: 900 }); await wait(300);
check('+ on a line adds one without opening anything', await p.evaluate(() => document.querySelector('.cart-line input[aria-label="Quantity"]').value === '2' && !document.querySelector('.modal')));
check('ledger rows are striped, names 16px bold, total 24px', await p.evaluate(() => { const ls = document.querySelectorAll('.cart-line'); const n = getComputedStyle(ls[0].querySelector('strong')); return getComputedStyle(ls[1]).backgroundColor !== getComputedStyle(ls[0]).backgroundColor && n.fontSize === '16px' && Number(n.fontWeight) >= 700 && parseFloat(getComputedStyle(document.querySelector('.totals .grand')).fontSize) >= 24; }));
check('Charge shows its key [F9] and sits on top (z-index 50) at the bottom', await p.evaluate(() => { const r = document.querySelector('.pay-row'); return /\[F9\]/.test(r.innerText) && getComputedStyle(r).zIndex === '50' && getComputedStyle(r).position === 'sticky'; }));
// quick actions
await p.keyboard.down('Alt'); await p.keyboard.press('d'); await p.keyboard.up('Alt'); await wait(100);
check('Alt+D / Discount puts the cursor in the discount', await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Discount'));
await p.keyboard.type('500'); await wait(200);
check('a discount shows as "Promos / member discount" in the totals', await p.evaluate(() => /Promos \/ member discount\s*− UGX 500/.test(document.querySelector('.totals').innerText)));
await p.screenshot({ path: path.join(out, 'pos-1440.png') });
for (let i = 0; i < 8; i++) { await p.focus('.pos-products input.search'); await p.keyboard.type('70200' + (10 + i)); await p.keyboard.press('Enter'); await wait(250); }
const seen = await p.evaluate(() => { const box = document.querySelector('.cart-lines').getBoundingClientRect(); return [...document.querySelectorAll('.cart-line')].filter((l) => { const r = l.getBoundingClientRect(); return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; }).length; });
await p.screenshot({ path: path.join(out, 'pos-lines.png') });
check('at 1440 × 900 at least 7 sale lines are in view at once', seen >= 7, seen);
await p.screenshot({ path: path.join(out, 'pos-many.png') });
const linesBefore = await p.evaluate(() => document.querySelectorAll('.cart-line').length);
await p.evaluate(() => [...document.querySelectorAll('.pos-cart button')].find((x) => /Clear all/.test(x.textContent)).click()); await wait(300);
check('Clear all empties the sale at once, with Undo (no confirm)', await p.evaluate(() => !document.querySelector('.cart-line') && !document.querySelector('.modal') && !!document.querySelector('.toast .toast-action')));
await p.evaluate(() => document.querySelector('.toast .toast-action').click()); await wait(300);
check('…Undo puts every line back', await p.evaluate((n) => document.querySelectorAll('.cart-line').length === n, linesBefore));
await p.evaluate(() => document.querySelector('.cart-line .line-remove').click()); await wait(300);
check('removing one line: gone at once, Undo offered', await p.evaluate((n) => document.querySelectorAll('.cart-line').length === n - 1 && /Removed/.test(document.querySelector('.toast')?.innerText || ''), linesBefore));
await p.evaluate(() => [...document.querySelectorAll('.toast .toast-action')].pop().click()); await wait(300);
check('…and Undo brings it back in its place', await p.evaluate((n) => document.querySelectorAll('.cart-line').length === n, linesBefore));
// training mode: practise a whole sale; nothing is saved or synced (no sale, no stock movement)
const counts = async () => { const r = (t) => owner(`/tenants/${tid}/records?t=${t}`).then((x) => x.total); return { sales: await r('sales'), moves: await r('movements') }; };
const before = await counts();
await p.evaluate(() => document.querySelector('.pos-training').click()); await wait(300);
check('Training: a striped banner says nothing is saved', await p.evaluate(() => /Training mode/.test(document.querySelector('.training-banner')?.innerText || '')));
await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true }))); await wait(1200);
check('…Charge gives a practice receipt marked TRAINING – NOT A SALE', await p.evaluate(() => /Training sale \(not saved\)/.test(document.querySelector('.modal')?.innerText || '') && /TRAINING – NOT A SALE/.test(document.querySelector('.modal .receipt')?.innerText || '')));
await p.keyboard.press('Escape'); await wait(4000);
const after = await counts();
check('…and no sale or stock movement reaches the cloud', JSON.stringify(after) === JSON.stringify(before), JSON.stringify({ before, after }));
await p.evaluate(() => document.querySelector('.pos-training').click()); await wait(300);
check('…Stop training: the banner goes', await p.evaluate(() => !document.querySelector('.training-banner')));
for (const code of ['7010001', '7010002']) { await p.focus('.pos-products input.search'); await p.keyboard.type(code); await p.keyboard.press('Enter'); await wait(300); }
check('no quick actions panel', await p.evaluate(() => !document.querySelector('.quick-tile')));
await p.evaluate(() => [...document.querySelectorAll('.pos-cart button')].find((x) => /^Hold$/.test(x.textContent.trim())).click()); await wait(800);
check('Hold parks the sale and starts a new one', await p.evaluate(() => !document.querySelector('.cart-line') && document.querySelectorAll('.sale-tab-wrap').length === 1));
await p.keyboard.down('Alt'); await p.keyboard.press('r'); await p.keyboard.up('Alt'); await wait(500);
check('Alt+R / Last receipt shows the last sale again', await p.evaluate(() => /Last receipt/.test(document.querySelector('.modal')?.innerText || '')));
await p.keyboard.press('Escape'); await wait(300);

// narrower screens: as before
await p.setViewport({ width: 1200, height: 900 }); await wait(500);
check('below 1280px the client strip is hidden and the till is as before', await p.evaluate(() => getComputedStyle(document.querySelector('.pos-side')).display === 'none' && getComputedStyle(document.querySelector('.pos')).gridTemplateColumns.split(' ').length === 2));
await p.setViewport({ width: 1280, height: 800 }); await wait(500);
check('at exactly 1280px: two sides, nothing spills sideways', await p.evaluate(() => getComputedStyle(document.querySelector('.pos')).gridTemplateColumns.split(' ').length === 2 && document.documentElement.scrollWidth <= 1280));
await p.screenshot({ path: path.join(out, 'pos-1280.png') });

// the customer display: a second window that follows the till (items, total) and needs no sign-in
const disp = await p.browserContext().newPage(); await disp.setViewport({ width: 1024, height: 720 });
await disp.goto(p.url().replace(/#.*$/, '') + '#/display', { waitUntil: 'networkidle2' }); await wait(800);
check('customer display opens without signing in, waiting for a sale', await disp.evaluate(() => /Your items will show here/.test(document.body.innerText) && !document.querySelector('.sidebar')));
await p.bringToFront();
await p.focus('.pos-products input.search'); await p.keyboard.type('7010001'); await p.keyboard.press('Enter'); await wait(800);
check('…it shows what the cashier adds, with the total', await disp.evaluate(() => /Calmex 500mg Tabs/.test(document.querySelector('.cd-lines')?.innerText || '') && /UGX/.test(document.querySelector('.cd-total')?.innerText || '')), await disp.evaluate(() => document.body.innerText.slice(0, 200)));
await disp.screenshot({ path: path.join(out, 'customer-display.png') });
await disp.close();
await p.evaluate(() => [...document.querySelectorAll('.pos-cart button')].find((x) => /Clear all/.test(x.textContent))?.click()); await wait(300);

// the till's tour: only when asked for from the help button (29 Dec 2026); a card beside each part, Next / Done
await p.setViewport({ width: 1440, height: 900 });
await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^rxpos-(tour|tip):/.test(k)) localStorage.removeItem(k); });
await p.reload({ waitUntil: 'networkidle2' }); await wait(2500);
check('first visit: the tour does not open by itself', await p.evaluate(() => !document.querySelector('.tour-card')));
await p.evaluate(() => document.querySelector('.page-help .help-q').click()); await wait(300);
await p.evaluate(() => [...document.querySelectorAll('.page-tip button')].find((x) => /step by step/.test(x.textContent)).click()); await wait(500);
check('the help button starts the tour at "Find or scan"', await p.evaluate(() => /1 of \d[\s\S]*Find or scan/.test(document.querySelector('.tour-card')?.innerText || '') && !!document.querySelector('.pos-products input.search.tour-lit')), await p.evaluate(() => JSON.stringify({ card: document.querySelector('.tour-card')?.innerText, keys: Object.keys(localStorage).filter((k) => /tour|tip/.test(k)), hash: location.hash })));
await p.screenshot({ path: path.join(out, 'pos-tour.png') });
for (let i = 0; i < 6 && await p.$('.tour-card'); i++) { await p.evaluate(() => [...document.querySelectorAll('.tour-card button')].pop().click()); await wait(200); }
check('…Next through the steps, then Done closes it', await p.evaluate(() => !document.querySelector('.tour-card') && !document.querySelector('.tour-lit')));
await p.reload({ waitUntil: 'networkidle2' }); await wait(2500);
check('…and it is not shown again', await p.evaluate(() => !document.querySelector('.tour-card')));

await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: T.tenant.slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
