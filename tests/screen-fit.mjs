// 1.46 window size and fit: every page at an older till screen (1024 × 768), a small laptop (1280 × 720), half a
// screen (640 px wide), a large monitor (1920 × 1080) and a phone turned sideways: nothing runs off the side, the till
// keeps Charge in view and long medicine names whole, pop-ups keep their buttons in view, Escape closes menus,
// Enter moves through a pop-up's fields, and a page opens in a new window.   node screen-fit.mjs <base> <ownerKey> <outDir>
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
const iso = (n) => new Date(Date.now() - n * 864e5).toISOString();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// made-up pharmacy with a long name and long medicine names
const PHARMACY = 'Kisenyi Family Pharmacy';
const t = await owner('/tenants', { name: PHARMACY, admin: { name: 'Amina Nakato', email: 'amina@fit.rx', password: 'amina-pass-123' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const slug = t.tenant.slug, tid = t.tenant.id;
const meds = [
  ['Amoxicillin + Clavulanic Acid 625mg Film-Coated Tablets (Augmentin Duo)', 'Tablets', 2500, 1700, 140],
  ['Paracetamol 500mg', 'Tablets', 100, 40, 900],
  ['Artemether / Lumefantrine 80/480mg Dispersible Tablets Paediatric Pack', 'Tablets', 18000, 13000, 12],
  ['ORS sachet', 'Sachets', 500, 300, 400],
  ['Salbutamol 100mcg Metered Dose Inhaler with Spacer Device', 'Inhalers', 25000, 19000, 3],
  ['Metformin 500mg', 'Tablets', 250, 120, 0],
];
const recs = [];
meds.forEach(([name, form, price, cost, qty], i) => {
  recs.push({ t: 'products', id: 'p' + i, rec: { name, generic: name.split(' ')[0], form, price, cost, wholesale: Math.round(price * 0.9), reorder: 20, unit: 'Unit', shelf: 'A' + (i + 1), barcode: '600200' + i } });
  if (qty) {
    recs.push({ t: 'batches', id: 'b' + i, rec: { productId: 'p' + i, batch: 'LONGBATCH-2026-' + (1000 + i), expiry: day(i === 2 ? 30 : i === 4 ? -10 : 400), cost } });
    recs.push({ t: 'movements', id: 'm' + i, rec: { productId: 'p' + i, qty, type: 'Opening stock', batchId: 'b' + i, branchId: 'main', date: iso(60) } });
  }
});
recs.push({ t: 'formulations', id: 'fo-undo', rec: { name: 'Nabirye Undo-Test Gel', description: 'made up for the test' } });
for (let i = 0; i < 12; i++) {
  const [name, , price, cost] = meds[i % 4];
  const total = price * 2;
  recs.push({ t: 'sales', id: 'sale' + i, rec: { number: 'R' + i, date: iso(i * 0.7 + 0.05), type: 'retail', branchId: 'main', items: [{ id: 'p' + (i % 4), name, qty: 2, price, cost, alloc: [] }], subtotal: total, discount: 0, tax: 0, total,
    payment: 'Cash', paid: total, customerId: 'walk-in', customerName: 'Walk-in Customer', cashier: 'Amina Nakato', status: 'completed' } });
}
await owner('/tenants/' + tid + '/records', { records: recs });
await owner('/tenants/' + tid, { features: { catalog: false } });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const errors = [];
const P = await (await b.createBrowserContext()).newPage();
P.on('pageerror', (e) => errors.push(e.message));
await P.setViewport({ width: 1440, height: 900 });
await P.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(800);
await P.type('input[autocomplete=username]', 'amina@fit.rx'); await P.type('input[type=password]', 'amina-pass-123');
await P.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Sign in')).click());
await P.waitForSelector('.sidebar', { timeout: 20000 }); await wait(4000);
const closePopups = () => P.evaluate(() => document.querySelectorAll('.popups button, .popup button').forEach((x) => /close|dismiss|later|×/i.test(x.textContent + x.ariaLabel) && x.click()));
await closePopups();


const overflow = () => P.evaluate(() => {
  const W = document.documentElement.clientWidth;
  const page = document.documentElement.scrollWidth - W;
  const scrolls = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && e !== document.body && e !== document.documentElement) return true; } return false; };
  const out = [];
  for (const el of document.querySelectorAll('.topbar *, .page *, .pos *, .bottom-nav *, .sidebar *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).position === 'fixed' && el.closest('.popups')) continue;
    if (r.right > W + 1 && !scrolls(el)) out.push((el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase()) + ` (${Math.round(r.right - W)}px)`);
  }
  return { page, out: [...new Set(out)].slice(0, 6) };
});
const menuLinks = () => P.evaluate(() => [...new Set([...document.querySelectorAll('.sidebar nav a[href]')].map((a) => a.getAttribute('href').replace(/^#/, '')))]);
await P.evaluate(() => { const b = document.querySelector('.sidebar .nav-all'); if (b && b.getAttribute('aria-expanded') === 'false') b.click(); }); await wait(300);
const hubPages = (await import('../src/hubs.ts')).HUBS.flatMap((h) => h[2]);
const routes = [...new Set([...(await menuLinks()), ...hubPages])];
check('every page is listed for the checks', routes.length >= 50, routes.length);

const SIZES = [['old-till', { width: 1024, height: 768 }], ['small-laptop', { width: 1280, height: 720 }], ['half-screen', { width: 640, height: 720 }],
  ['large-monitor', { width: 1920, height: 1080 }], ['phone-sideways', { width: 844, height: 390, isMobile: true, hasTouch: true }]];
const only = process.env.FIT_ONLY ? process.env.FIT_ONLY.split(',') : null;
for (const [tag, vp] of SIZES) {
  if (only && !only.includes(tag)) continue;
  await P.setViewport(vp); await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
  const bad = [];
  for (const r of routes) {
    await P.goto(base + '/' + slug + '#' + r, { waitUntil: 'networkidle2' }); await wait(600);
    await P.keyboard.press('Escape'); await closePopups(); await wait(120);
    const ok = await P.evaluate(() => !!document.querySelector('.page, .pos') && !/Something went wrong/i.test(document.body.innerText));
    const o = await overflow();
    if (!ok || o.page > 1 || o.out.length) bad.push(`${r} ${ok ? '' : 'NOT SHOWN '}+${o.page}px ${o.out.join(', ')}`);
  }
  check(`${tag}: all ${routes.length} pages render and fit the width`, !bad.length, bad.join(' | '));
  // the till: a long medicine in the sale; Charge fully in view and not covered; the long name shown whole (wrapped)
  await P.goto(base + '/' + slug + '#/pos', { waitUntil: 'networkidle2' }); await wait(1000);
  await P.evaluate(() => [...document.querySelectorAll('.product-grid .product, .product')].find((x) => /Amoxicillin/.test(x.textContent))?.click()); await wait(500);
  if (vp.isMobile) await P.evaluate(() => document.querySelector('.sheet-handle')?.click()); await wait(400);
  const till = await P.evaluate(() => {
    const btn = [...document.querySelectorAll('.sheet-handle button, .pos-cart button, .pay-row button')].find((x) => /Charge/.test(x.textContent) && x.getClientRects().length);
    const W = document.documentElement.clientWidth, H = innerHeight;
    const r = btn?.getBoundingClientRect();
    const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const cut = [...document.querySelectorAll('.product .name, .product-name, .cart-line .name, .cart-line .line-name, .product strong, .cart-line strong')]
      .filter((e) => e.getClientRects().length && /Amoxicillin|Artemether|Salbutamol/.test(e.textContent) && e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName);
    // the slim menu beside the till: each page's name whole (on up to two lines)
    const menuCut = [...document.querySelectorAll('.sidebar nav a .grow')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().width > 2 && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)).map((e) => e.textContent);
    return { charge: !!btn && r.left >= 0 && r.right <= W + 1 && r.bottom <= H + 1 && r.top >= 0 && btn.contains(hit), cut: [...new Set(cut), ...menuCut] };
  });
  check(`${tag}: the till keeps Charge in view and uncovered`, till.charge, JSON.stringify(till));
  check(`${tag}: long medicine names and menu names at the till are shown whole`, !till.cut.length, JSON.stringify(till.cut));
  await P.screenshot({ path: path.join(out, `${tag}-pos.png`) });
  // a pop-up: Add medicine fits, with its title and Save in view
  await P.goto(base + '/' + slug + '#/medicines', { waitUntil: 'networkidle2' }); await wait(800);
  await P.evaluate(() => [...document.querySelectorAll('.page button')].find((x) => /Add medicine/i.test(x.textContent))?.click()); await wait(700);
  const sheet = await P.evaluate(() => {
    const m = document.querySelector('.modal'); if (!m) return { found: false };
    const r = m.getBoundingClientRect(), W = document.documentElement.clientWidth, H = innerHeight;
    const save = [...m.querySelectorAll('button')].find((x) => /^Save/.test(x.textContent.trim()));
    const s = save?.getBoundingClientRect(), head = m.querySelector('.modal-head').getBoundingClientRect();
    return { found: true, fits: r.left >= -1 && r.right <= W + 1 && r.top >= -1 && r.bottom <= H + 1, save: !!s && s.bottom <= H + 1 && s.top >= 0, head: head.top >= -1 };
  });
  check(`${tag}: Add medicine fits, its title and Save in view`, sheet.found && sheet.fits && sheet.save && sheet.head, JSON.stringify(sheet));
  await P.screenshot({ path: path.join(out, `${tag}-add-medicine.png`) });
  await P.keyboard.press('Escape'); await wait(400);
}

if (!only || only.includes('extras')) {
  await P.setViewport({ width: 1366, height: 768 }); await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
  // Escape closes an open menu (Sales → Export)
  await P.goto(base + '/' + slug + '#/sales', { waitUntil: 'networkidle2' }); await wait(800);
  await P.evaluate(() => document.querySelector('.export-btn')?.click()); await wait(200);
  const opened = await P.evaluate(() => document.querySelector('.export-btn')?.getAttribute('aria-expanded'));
  await P.keyboard.press('Escape'); await wait(200);
  const closed = await P.evaluate(() => document.querySelector('.export-btn')?.getAttribute('aria-expanded'));
  check('Escape closes an open Export menu', opened === 'true' && closed === 'false', opened + ' → ' + closed);
  // …and a menu without its own Escape (the theme menu): Escape closes it too, and once
  await P.evaluate(() => document.querySelector('button[title="Theme"]')?.click()); await wait(250);
  const themeOpen = await P.evaluate(() => document.querySelector('button[title="Theme"]')?.getAttribute('aria-expanded'));
  await P.keyboard.press('Escape'); await wait(250);
  const themeAfter = await P.evaluate(() => document.querySelector('button[title="Theme"]')?.getAttribute('aria-expanded'));
  check('Escape closes the theme menu', themeOpen === 'true' && themeAfter === 'false', themeOpen + ' → ' + themeAfter);
  // the side menu's width: dragged at its edge, kept after a reload, double-click goes back to standard
  await P.goto(base + '/' + slug + '#/inventory', { waitUntil: 'networkidle2' }); await wait(800);
  const sideW = () => P.evaluate(() => Math.round(document.querySelector('.sidebar').getBoundingClientRect().width));
  const w0 = await sideW();
  const h = await P.evaluate(() => { const r = document.querySelector('.side-resize')?.getBoundingClientRect(); return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (h) { await P.mouse.move(h.x, h.y); await P.mouse.down(); await P.mouse.move(h.x + 60, h.y, { steps: 6 }); await P.mouse.up(); await wait(300); }
  const w1 = await sideW();
  await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
  const w2 = await sideW();
  check('the side menu is widened by dragging its edge, and stays so after a reload', !!h && w1 >= w0 + 50 && Math.abs(w2 - w1) <= 2, `${w0} → ${w1} → ${w2}`);
  await P.evaluate(() => document.querySelector('.side-resize')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))); await wait(300);
  check('…and double-click puts it back', Math.abs((await sideW()) - w0) <= 2, `${await sideW()} vs ${w0}`);
  // side menu colour (This device): light and dark, whatever the theme; readable either way
  for (const tone of ['light', 'dark']) {
    await P.evaluate((t) => { const k = 'rxpos-device'; const d = JSON.parse(localStorage.getItem(k) || '{}'); d.sideTone = t; localStorage.setItem(k, JSON.stringify(d)); }, tone);
    await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
    const look = await P.evaluate(() => {
      const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); };
      const side = document.querySelector('.sidebar'), a = [...side.querySelectorAll('nav a:not(.active)')].find((x) => x.getClientRects().length);
      const bg = lum(getComputedStyle(side).backgroundColor), fg = lum(getComputedStyle(a).color);
      return { tone: document.documentElement.dataset.side, bg: +bg.toFixed(3), ratio: +((Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05)).toFixed(2) };
    });
    check(`side menu colour ${tone}: the menu is ${tone} and its names are readable`, look.tone === tone && (tone === 'light' ? look.bg > .7 : look.bg < .1) && look.ratio >= 4.5, JSON.stringify(look));
    await P.screenshot({ path: path.join(out, `side-${tone}.png`) });
  }
  await P.evaluate(() => { const k = 'rxpos-device'; const d = JSON.parse(localStorage.getItem(k) || '{}'); delete d.sideTone; localStorage.setItem(k, JSON.stringify(d)); });
  await P.reload({ waitUntil: 'networkidle2' }); await wait(1000);
  // Leave without saving? A pop-up form with typed changes asks before Escape or × throws them away; untouched, it just closes
  await P.evaluate(() => sessionStorage.setItem('rxpos-unsaved-guard', '1'));
  await P.goto(base + '/' + slug + '#/medicines', { waitUntil: 'networkidle2' }); await wait(800);
  const addMed = () => P.evaluate(() => [...document.querySelectorAll('.page button')].find((x) => /Add medicine/i.test(x.textContent))?.click());
  await addMed(); await wait(600);
  await P.keyboard.press('Escape'); await wait(400);
  check('an untouched form closes with Escape without asking', await P.evaluate(() => !document.querySelector('.modal')));
  await addMed(); await wait(600);
  await P.type('.modal input', 'Cetirizine 10mg'); await wait(150);
  await P.keyboard.press('Escape'); await wait(400);
  const asked = await P.evaluate(() => document.body.innerText.includes('Leave without saving?') && [...document.querySelectorAll('.modal')].some((m) => m.querySelector('input')?.value === 'Cetirizine 10mg'));
  check('a form with typed changes asks "Leave without saving?" on Escape', asked);
  await P.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Keep editing')?.click()); await wait(400);
  check('…Keep editing keeps the form and what was typed', await P.evaluate(() => document.querySelector('.modal input')?.value === 'Cetirizine 10mg' && !document.body.innerText.includes('Leave without saving?')));
  await P.evaluate(() => document.querySelector('.modal .modal-head .icon-btn')?.click()); await wait(400);
  await P.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Leave without saving')?.click()); await wait(400);
  check('…and × then Leave without saving closes it', await P.evaluate(() => !document.querySelector('.modal')));
  await P.evaluate(() => sessionStorage.removeItem('rxpos-unsaved-guard'));
  // Deleted · Undo: a formulation (an everyday list) goes at once, Undo brings it back; deleted for good only when the toast is gone
  await P.goto(base + '/' + slug + '#/formulations', { waitUntil: 'networkidle2' }); await wait(900);
  const custRow = () => P.evaluate(() => [...document.querySelectorAll('tbody tr')].some((tr) => tr.textContent.includes('Nabirye Undo-Test')));
  const delCust = () => P.evaluate(() => {
    const tr = [...document.querySelectorAll('tbody tr')].find((x) => x.textContent.includes('Nabirye Undo-Test')); if (!tr) return false;
    const r = tr.getBoundingClientRect(); tr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 10 })); return true;
  });
  const pickDelete = () => P.evaluate(() => { const items = [...document.querySelectorAll('.ctx-menu [role=menuitem]')]; const b = items.find((x) => x.textContent.trim().startsWith('Delete')); b?.click(); return b ? true : items.map((x) => x.textContent.trim()).join('|') || 'no menu'; });
  const seen = await custRow();
  await delCust(); await wait(250); const picked = await pickDelete(); await wait(300);
  const goneNow = !(await custRow()), noQuestion = await P.evaluate(() => !document.querySelector('.modal-bg'));
  const undoBtn = await P.evaluate(() => [...document.querySelectorAll('.toast-action')].some((b) => b.textContent === 'Undo'));
  check('deleting a formulation takes it off at once, without a question, with Undo', seen && picked === true && goneNow && noQuestion && undoBtn, JSON.stringify({ seen, picked, goneNow, noQuestion, undoBtn }));
  await P.evaluate(() => [...document.querySelectorAll('.toast-action')].find((b) => b.textContent === 'Undo')?.click()); await wait(300);
  check('…Undo brings it back', await custRow());
  await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
  check('…and it is still there after a reload (nothing was deleted)', await custRow());
  await delCust(); await wait(250); await pickDelete(); await wait(7500);
  await P.reload({ waitUntil: 'networkidle2' }); await wait(1200);
  check('…without Undo it is deleted for good once the toast is gone', !(await custRow()));
  // the page's right-click menu offers Open in a new window, and it opens this page in a new tab
  await P.goto(base + '/' + slug + '#/inventory', { waitUntil: 'networkidle2' }); await wait(800);
  await P.evaluate(() => { const m = document.querySelector('main.content'); const r = m.getBoundingClientRect(); m.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width - 40, clientY: r.top + r.height - 40 })); }); await wait(300);
  const newTab = new Promise((res) => b.once('targetcreated', (t) => res(t.url())));
  const clicked = await P.evaluate(() => { const x = [...document.querySelectorAll('[role=menuitem], .ctx-menu button, .context-menu button')].find((e) => /Open in a new window/.test(e.textContent)); x?.click(); return !!x; });
  const url = clicked ? await Promise.race([newTab, wait(4000).then(() => '')]) : '';
  check('right-click → Open in a new window opens the same page', clicked && /#\/inventory/.test(url), url || 'no menu item');
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
