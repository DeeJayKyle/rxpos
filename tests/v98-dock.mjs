// 1.34 (the owner's request, 1 Dec 2026): on computers the bottom bar floats as a macOS-style Dock: centred, the
// same role-checked items as the phone's bar (Home · Stock · raised Sell · Sales · More), icons growing under the
// mouse, a dot under the page you are on, tucked away on the till until the mouse reaches it, off in This device.
//   node v98-dock.mjs <base> <ownerKey> <outDir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { CHROME } from './chrome.mjs';
const [base, ownerKey, out = '.output/v98'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 160) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

const t = await owner('/tenants', { name: 'Dock Pharmacy', admin: { name: 'Dora', email: 'dora@test.rx', password: 'dora-pass-1234' } });
const slug = t.tenant.slug, tid = t.tenant.id;
await owner('/tenants/' + tid + '/users', { user: { name: 'Dee Dispenser', email: 'dee@staff.rx', role: 'dispenser', password: 'dee-pass-1234' } });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const signIn = async (email, pw, width = 1366) => {
  const p = await (await b.createBrowserContext()).newPage();
  await p.setViewport({ width, height: 860 });
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', pw);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.bottom-nav', { timeout: 20000 }); await wait(1500);
  return p;
};
const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(800); };
const dock = (p) => p.evaluate(() => {
  const n = document.querySelector('.bottom-nav'), r = n.getBoundingClientRect(), s = getComputedStyle(n);
  return { shown: s.display !== 'none', left: r.left, right: r.right, bottom: r.bottom, width: r.width, vw: innerWidth, vh: innerHeight,
    items: [...n.querySelectorAll(':scope > a, :scope > button')].map((x) => x.innerText.trim()) };
});

// ---- the owner on a computer ----
const p = await signIn('dora@test.rx', 'dora-pass-1234');
await go(p, '#/');
let d = await dock(p);
check('computer: the Dock is off until it is switched on (2026-12 audit)', !d.shown, JSON.stringify(d));
const dockOn = async (x) => { await x.evaluate(() => localStorage.setItem('rxpos-behaviour', JSON.stringify({ ...JSON.parse(localStorage.getItem('rxpos-behaviour') || '{}'), dock: true }))); await x.reload({ waitUntil: 'networkidle2' }); await x.waitForSelector('.sidebar', { timeout: 20000 }); await wait(800); };
await dockOn(p); d = await dock(p);
check('computer: the Dock shows at the bottom', d.shown && d.bottom < d.vh && d.bottom > d.vh - 40, JSON.stringify(d));
check('computer: it is centred and not full width', Math.abs((d.left + d.right) / 2 - d.vw / 2) < 2 && d.width < d.vw * 0.6, JSON.stringify(d));
check('computer: Home · Stock · Sell · Sales · More', d.items.join('·') === 'Home·Stock·Sell·Sales·More', d.items.join('·'));
check('computer: a dot under the page you are on', await p.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav a.active'), '::after').content !== 'none'));
await p.screenshot({ path: `${out}/dock-desktop.png` });

// magnify: the icon under the mouse grows most, its neighbours less, the far ones not at all
const stock = await p.evaluate(() => { const r = [...document.querySelectorAll('.bottom-nav > a')].find((a) => /Stock/.test(a.innerText)).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await p.mouse.move(stock.x - 30, stock.y); await p.mouse.move(stock.x, stock.y, { steps: 4 }); await wait(250);
const m = await p.evaluate(() => [...document.querySelectorAll('.bottom-nav > a, .bottom-nav > button')].map((x) => Number(x.style.getPropertyValue('--m') || 0)));
check('magnify: the icon under the mouse grows most', m[1] > 0.9 && m[1] === Math.max(...m), m.join());
check('magnify: its neighbours less, the far end not at all', m[0] > 0 && m[0] < m[1] && m[4] === 0, m.join());
await p.screenshot({ path: `${out}/dock-magnify.png` });
await p.mouse.move(d.vw / 2, 200); await wait(250);
check('magnify: everything settles when the mouse leaves', await p.evaluate(() => [...document.querySelectorAll('.bottom-nav > a, .bottom-nav > button')].every((x) => !x.style.getPropertyValue('--m'))));

// the till: the Dock tucks away below the screen, and comes up when the mouse reaches it
await go(p, '#/pos'); await wait(500);
d = await dock(p);
check('till: the Dock is tucked away (only its edge shows)', d.bottom > d.vh + 40, JSON.stringify(d));
await p.mouse.move(d.vw / 2, d.vh - 60); await p.mouse.move(d.vw / 2, d.vh - 2, { steps: 6 });
for (let i = 0; i < 10 && (await dock(p)).bottom >= d.vh; i++) await wait(200); // the slide takes about a third of a second
d = await dock(p);
check('till: it slides up when the mouse reaches the bottom edge', d.bottom < d.vh, JSON.stringify(d));

// the More button opens every page; a click on Stock goes there
await go(p, '#/');
await p.evaluate(() => [...document.querySelectorAll('.bottom-nav > button')].find((x) => /More/.test(x.innerText)).click()); await wait(300);
check('More opens all the pages', !!(await p.$('.mega-sheet')));
await p.keyboard.press('Escape'); await wait(200);
await p.evaluate(() => [...document.querySelectorAll('.bottom-nav > a')].find((x) => /Stock/.test(x.innerText)).click()); await wait(600);
check('a click on Stock opens the stock page', await p.evaluate(() => location.hash === '#/inventory'), await p.evaluate(() => location.hash));

// off in This device → Extras: the switch is there and hides it
await go(p, '#/device'); await wait(400);
await p.evaluate(() => { for (const b of document.querySelectorAll('button, [role=tab]')) if (/^Extras$/.test(b.textContent.trim())) b.click(); }); await wait(300);
check('This device lists the Dock switch', await p.evaluate(() => /Dock/.test(document.querySelector('.page')?.innerText || '')));
await p.evaluate(() => { localStorage.setItem('rxpos-behaviour', JSON.stringify({ ...JSON.parse(localStorage.getItem('rxpos-behaviour') || '{}'), dock: false })); });
await p.reload({ waitUntil: 'networkidle2' }); await p.waitForSelector('.sidebar', { timeout: 20000 }); await wait(800);
check('switched off: no Dock on the computer', !(await dock(p)).shown);

// ---- a dispenser: only the pages their role may open ----
const dee = await signIn('dee@staff.rx', 'dee-pass-1234');
await go(dee, '#/');
const deeItems = (await dock(dee)).items;
check('dispenser: the Dock has only their pages (the phone bar\'s rule)', deeItems.join('·') === 'Home·Stock·Sell·Sales·More', deeItems.join('·'));

// ---- a phone keeps its own bar, full width ----
const ph = await signIn('dora@test.rx', 'dora-pass-1234', 390);
await go(ph, '#/');
d = await dock(ph);
check('phone: the bottom bar is unchanged (spans the screen)', d.shown && d.width > d.vw - 40, JSON.stringify(d));

await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
