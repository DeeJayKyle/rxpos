// 1.46 branch rules end to end: own prices at each branch (off by default, an owner setting), stock alert levels per
// branch and opening hours per branch. The till at a branch charges its own price only while the setting is on; the
// cloud checks the sale against that price; other branches keep the usual price. Fictional data only.
//   node v100-branch-rules.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 240) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const until = async (p, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(300); } return false; };
const cloud = async (t, tid, q = '') => (await owner(`/tenants/${tid}/records?t=${t}${q}`)).rows || [];
const eventually = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await wait(500); } return false; };

const t = await owner('/tenants', { name: 'Branch Rules Pharmacy', admin: { name: 'Rose Admin', email: 'rose@branch.rx', password: 'rose-pass-1234' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const tid = t.tenant.id, slug = t.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false } });
await owner(`/tenants/${tid}/branches`, { branch: { id: 'b2', name: 'Ntinda branch' } });
const now = new Date().toISOString();
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Branch Tabs 250mg', form: 'Tablets', unit: 'Tablet', price: 1000, wholesale: 900, cost: 600, reorder: 10 } },
  { t: 'batches', id: 'bt1', rec: { productId: 'p1', batch: 'BR1', expiry: '2030-01-01', cost: 600 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 50, type: 'Opening stock', batchId: 'bt1', branchId: 'main', date: now } },
  { t: 'movements', id: 'm2', rec: { productId: 'p1', qty: 8, type: 'Opening stock', batchId: 'bt1', branchId: 'b2', date: now } },
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const p = await (await b.createBrowserContext()).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'branches']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'rose@branch.rx'); await p.type('input[type=password]', 'rose-pass-1234');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
const go = async (hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(900); };
const setVal = (sel, v) => p.evaluate((s, val) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
const click = (text, scope = 'body') => p.evaluate((tx, sc) => { const x = [...document.querySelectorAll(sc + ' button')].find((e) => e.textContent.trim().startsWith(tx)); x?.click(); return !!x; }, text, scope);
const sync = async () => { await p.evaluate(() => window.dispatchEvent(new Event('rxpos-refresh'))); await wait(800); await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 15000); await wait(500); };
const sell = async () => {
  await go('#/pos');
  await setVal('.search-row input', 'Branch Tabs'); await wait(500);
  const shown = await p.evaluate(() => document.querySelector('.product .price')?.innerText || '');
  await p.evaluate(() => document.querySelector('.product')?.click()); await wait(300);
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true })));
  await until(p, () => /Sale complete/.test(document.querySelector('.modal')?.innerText || ''), 8000);
  const num = await p.evaluate(() => document.querySelector('.modal')?.innerText.match(/\bR-[A-Z0-9]+-\d{2,}-\d{6,}\b|\bR[0-9A-Z]{7}\b/)?.[0] || null);
  await p.keyboard.press('Escape'); await wait(300);
  return { shown, num };
};
const saleOf = async (num) => { let s = null; await eventually(async () => { s = (await cloud('sales', tid, '&q=' + num))[0]?.rec; return !!s; }); return s; };

// the setting: on the Branches page, off by default
await go('#/branches'); await p.evaluate(() => document.querySelectorAll('.branch-card').forEach((d) => { d.open = true; })); await wait(300);
const toggle = await p.evaluate(() => { const r = [...document.querySelectorAll('.settings-row')].find((x) => /Own prices at each branch/.test(x.innerText)); return r ? r.querySelector('input').checked : null; });
check('Branches has "Own prices at each branch", off by default', toggle === false, toggle);
check('each branch card shows its hours and a Prices & alert levels button', await p.evaluate(() => document.querySelectorAll('.branch-card .branch-hours').length === 2 && [...document.querySelectorAll('.branch-card button')].filter((x) => /Prices & alert levels/.test(x.textContent)).length === 2));

// a branch price typed while the setting is off is not possible; alert level is
await p.evaluate(() => [...document.querySelectorAll('.branch-card')].find((c) => /Ntinda/.test(c.innerText)).querySelector('button.btn.sm.ghost:last-of-type') && [...[...document.querySelectorAll('.branch-card')].find((c) => /Ntinda/.test(c.innerText)).querySelectorAll('button')].find((x) => /Prices & alert/.test(x.textContent)).click());
await p.waitForSelector('.modal', { timeout: 5000 });
await setVal('.modal .picker input', 'Branch'); await wait(400);
await p.evaluate(() => document.querySelector('.modal .picker-list button')?.click()); await wait(300);
check('with the setting off, the branch price box is locked and says why', await p.evaluate(() => document.querySelector('.modal input[aria-label^="Branch Tabs 250mg price"]')?.disabled === true && /Own prices are off/.test(document.querySelector('.modal').innerText)));
await setVal('.modal input[aria-label^="Branch Tabs 250mg alert level"]', '5');
await click('Save', '.modal .form-actions'); await wait(800);
await sync();
let rec = null;
check('the alert level is saved for Ntinda only; the usual level stays', await eventually(async () => { rec = (await cloud('products', tid, '&q=Branch'))[0]?.rec; return rec?.branchReorder?.b2 === 5 && rec.reorder === 10; }), JSON.stringify(rec));
await go('#/branches'); await p.evaluate(() => document.querySelectorAll('.branch-card').forEach((d) => { d.open = true; })); await wait(300);
const lows = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.branch-card')].map((c) => [/Ntinda/.test(c.innerText) ? 'b2' : 'main', [...c.querySelectorAll('.kv')].find((k) => /Low/.test(k.innerText))?.querySelector('strong')?.innerText])));
check('Ntinda (8 left, its level 5) is not low; the main branch (50) is not either', lows.b2 === '0' && lows.main === '0', JSON.stringify(lows));

// turn on own prices, set Ntinda's price
await p.evaluate(() => [...document.querySelectorAll('.settings-row')].find((x) => /Own prices at each branch/.test(x.innerText)).querySelector('input').click()); await wait(800);
await p.evaluate(() => [...[...document.querySelectorAll('.branch-card')].find((c) => /Ntinda/.test(c.innerText)).querySelectorAll('button')].find((x) => /Prices & alert/.test(x.textContent)).click());
await p.waitForSelector('.modal', { timeout: 5000 });
check('the medicine with its own level is listed straight away', await p.evaluate(() => !!document.querySelector('.modal input[aria-label^="Branch Tabs 250mg price"]')));
await setVal('.modal input[aria-label^="Branch Tabs 250mg price"]', '1200');
await click('Save', '.modal .form-actions'); await wait(800);
await sync();
check('the price is saved for Ntinda; the usual price stays 1,000', await eventually(async () => { rec = (await cloud('products', tid, '&q=Branch'))[0]?.rec; return rec?.branchPrice?.b2 === 1200 && rec.price === 1000; }), JSON.stringify(rec));
check('the setting is on in the cloud', await eventually(async () => (await cloud('settings', tid))[0]?.rec?.branchPrices === true));
check('both changes are in the audit log', await eventually(async () => (await cloud('audit', tid, '&q=Branch%20prices')).length >= 2));

// the main branch's till charges the usual price
const s1 = await sell();
const r1 = await saleOf(s1.num);
check('the main branch till shows and charges 1,000', /1,000/.test(s1.shown) && r1?.total === 1000, `${s1.shown} / ${r1?.total}`);

// this device switches to Ntinda: its till charges 1,200
await go('#/branches'); await p.evaluate(() => document.querySelectorAll('.branch-card').forEach((d) => { d.open = true; })); await wait(300);
await p.evaluate(() => [...[...document.querySelectorAll('.branch-card')].find((c) => /Ntinda/.test(c.innerText)).querySelectorAll('button')].find((x) => /Use on this device/.test(x.textContent))?.click());
await wait(400); await click('Switch', '.modal.dialog'); await wait(1500);
check('this device now works as Ntinda', await until(p, () => /Ntinda/.test(document.querySelector('.branch-pill')?.innerText || ''), 5000));
const s2 = await sell();
const r2 = await saleOf(s2.num);
check('the Ntinda till shows and charges its own 1,200', /1,200/.test(s2.shown) && r2?.total === 1200 && r2?.branchId === 'b2', `${s2.shown} / ${r2?.total} / ${r2?.branchId}`);
await wait(1500);
check('the cloud does not flag a sale at the branch price', (await cloud('anomalies', tid)).filter((a) => a.rec.saleNumber === s2.num).length === 0);

// opening hours: Ntinda's hours set so that it is closed now; the till says so but still sells
await go('#/branches'); await p.evaluate(() => document.querySelectorAll('.branch-card').forEach((d) => { d.open = true; })); await wait(300);
const [o, c] = await p.evaluate(() => { const hm = (d) => d.toTimeString().slice(0, 5); const n = Date.now(); return [hm(new Date(n + 2 * 36e5)), hm(new Date(n + 3 * 36e5))]; });
await p.evaluate(() => [...document.querySelectorAll('.branch-card')].find((x) => /Ntinda/.test(x.innerText)).querySelector('.branch-hours button').click());
await p.waitForSelector('.modal input[type=time]', { timeout: 5000 });
await p.evaluate((a, z) => { const [i1, i2] = document.querySelectorAll('.modal input[type=time]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i1, a); i1.dispatchEvent(new Event('input', { bubbles: true })); set.call(i2, z); i2.dispatchEvent(new Event('input', { bubbles: true })); }, o, c);
await click('Save hours', '.modal'); await wait(800);
check('the card shows the hours and Closed now', await until(p, () => /Closed now/.test([...document.querySelectorAll('.branch-card')].find((x) => /Ntinda/.test(x.innerText))?.innerText || ''), 5000));
await go('#/pos');
check('the Ntinda till says the branch is closed now', await until(p, () => /closed now/.test(document.querySelector('.branch-closed')?.innerText || ''), 5000));
await sync();
check('the hours are in the shared settings', await eventually(async () => { const h = (await cloud('settings', tid))[0]?.rec?.branchHours?.b2; return h?.open === o && h?.close === c; }));

// the setting off again: Ntinda charges the usual price, and the price typed in is kept
await go('#/branches'); await p.evaluate(() => document.querySelectorAll('.branch-card').forEach((d) => { d.open = true; })); await wait(300);
await p.evaluate(() => [...document.querySelectorAll('.settings-row')].find((x) => /Own prices at each branch/.test(x.innerText)).querySelector('input').click()); await wait(800);
const s3 = await sell();
const r3 = await saleOf(s3.num);
check('with the setting off, Ntinda charges the usual 1,000', /1,000/.test(s3.shown) && r3?.total === 1000, `${s3.shown} / ${r3?.total}`);
await sync();
check('…and its own price is kept for next time', ((await cloud('products', tid, '&q=Branch'))[0]?.rec?.branchPrice?.b2) === 1200);
check('no page errors', !errors.length, errors.join(' | '));
await b.close();

await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
