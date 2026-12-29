// The December 2026 upgrade in the app, against the local cloud: search in a worker, long tables, batch split and
// short-expiry offer on the till, AI helpers (their answers are stand-ins: no outside service is asked), scans that wait,
// the stock conflict drawer, a pending payment and a plan renewal. Fictional data only.   node v105-ai-till.mjs <base> <ownerKey>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();

const t = await owner('/tenants', { name: 'Upgrade Pharmacy', admin: { name: 'Ada Admin', email: 'ada@upg.rx', password: 'ada-pass-1234' } });
const slug = t.tenant.slug, tid = t.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false, ai: true } });
const med = (id, name, price, o = {}) => ({ t: 'products', id, rec: { name, generic: name.split(' ')[0], form: 'Tablets', unit: 'Tablet', price, cost: 500, reorder: 0, ...o } });
const batch = (id, productId, no, exp, qty) => [{ t: 'batches', id, rec: { productId, batch: no, expiry: exp, cost: 500 } }, { t: 'movements', id: 'm-' + id, rec: { productId, qty, type: 'Opening stock', batchId: id, branchId: 'main', date: ago(20) } }];
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'settings', id: 'settings', rec: { name: 'Upgrade Pharmacy', quietFrom: 0, quietTo: 0, clientCapture: 'optional', clearance: { on: true, days: 45, pct: 15 } } },
  med('p1', 'Zedoxil 500mg', 1000), ...batch('a1', 'p1', 'ZA1', day(20), 18), ...batch('b1', 'p1', 'ZB1', day(400), 60),
  med('p2', 'Quinacet 100mg', 2000), ...batch('a2', 'p2', 'QA1', day(300), 40),
  med('p3', 'Oversoldin 10mg', 800), ...batch('a3', 'p3', 'OA1', day(200), 5), ...batch('b3', 'p3', 'OB1', day(500), 30),
  { t: 'movements', id: 's1', rec: { productId: 'p3', qty: -5, type: 'Sale', ref: 'S-T1-1', batchId: 'a3', branchId: 'main', user: 'Ann', date: ago(1) } },
  { t: 'movements', id: 's2', rec: { productId: 'p3', qty: -3, type: 'Sale', ref: 'S-T2-1', batchId: 'a3', branchId: 'main', user: 'Ben', date: ago(0.9) } },
] });
for (let k = 0; k < 3; k++) await owner('/tenants/' + tid + '/records', { records: Array.from({ length: 90 }, (_, j) => k * 90 + j).flatMap((i) => [med('x' + i, `Filler ${String(i).padStart(3, '0')} 5mg`, 700), ...batch('xb' + i, 'x' + i, 'F' + i, day(500), 10)]) });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const p = await (await b.createBrowserContext()).newPage();
await p.setViewport({ width: 1366, height: 900 });
p.on('dialog', (d) => d.dismiss().catch(() => {}));
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
// stand-ins for the services this local cloud doesn't have
let blocked = ''; // a file that can't be fetched, as when the internet drops
const asked = []; let ai = 'ok'; let paid = false;
const inv = () => ({ id: 'i1', provider: 'mtn', phone: '256772123456', amount: 500000, currency: 'UGX', status: paid ? 'PAID' : 'PENDING', createdAt: ago(0), paidUntil: paid ? day(395) : null });
const plan = () => ({ name: 'Standard', price: 500000, currency: 'UGX', period: 'year', paidUntil: paid ? day(395) : day(30) });
const REPLY = {
  '/api/ai/scan': (q) => (q.kind === 'prescription' ? { kind: 'prescription', prescriber: 'Dr Okello', items: [{ name: 'Zedoxil 500mg', qty: 10, unit: 'tablet', directions: '1 twice a day', confidence: 0.93 }, { name: 'Quinacet 100mg', qty: 5, unit: 'tablet', directions: 'at night', confidence: 0.5 }] }
    : { kind: 'invoice', lines: [{ name: 'Quinacet 100mg', batch: 'QN9', expiry: day(600), boxes: 2, unitsPerBox: 10, unitCostUGX: 520, confidence: 0.7 }] }),
  '/api/ai/drug-info': () => ({ interactions: [{ drugs: ['zedoxil', 'quinacet'], severity: 'moderate', effect: 'A made-up effect.', advice: 'A made-up tip.' }], sources: [], summary: '' }),
  '/api/ai/omnibar': () => ({ action: 'NAVIGATE', to: '/expiry', label: 'Expiry' }),
  '/api/payments/pending': () => ({ payments: [{ provider: 'mtn', ref: 'R1', phone: '256772000111', amount: 42000, status: 'PENDING', cashier: 'Ann', createdAt: ago(0.01) }] }),
  '/api/payments/verify-status': () => ({ payment: { provider: 'mtn', ref: 'R1', amount: 42000, status: 'SUCCESSFUL' } }),
  '/api/billing': () => ({ plan: plan(), networks: { mtn: true, airtel: false }, invoices: paid ? [inv()] : [] }),
  '/api/billing/renew': () => ({ invoice: inv() }),
  '/api/billing/status': () => { paid = true; return { invoice: inv(), plan: plan() }; },
};
await p.setRequestInterception(true);
p.on('request', (r) => {
  if (blocked && r.url().includes(blocked)) return r.abort('internetdisconnected');
  const u = new URL(r.url()), h = u.origin === base && REPLY[u.pathname];
  const isAi = u.pathname.startsWith('/api/ai/');
  if (r.method() === 'OPTIONS' || (!h && !(isAi && ai === 'busy'))) return r.continue();
  const q = r.postData() ? JSON.parse(r.postData()) : {};
  if (isAi) asked.push({ path: u.pathname, q });
  const busy = isAi && ai === 'busy';
  r.respond({ status: busy ? 429 : 200, contentType: 'application/json', body: JSON.stringify(busy ? { error: 'used up', fallback: true, daily: true } : h(q)) });
});
const until = async (fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(150); } return false; };
const has = (sel) => until((s) => !!document.querySelector(s), 15000, sel);
const text = (sel) => p.evaluate((s) => document.querySelector(s)?.innerText || '', sel);
const click = (re, sel = 'button') => p.evaluate((s, r) => { const x = [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.disabled).find((e) => new RegExp(r).test((e.innerText + ' ' + (e.getAttribute('aria-label') || '')).trim())); x?.click(); return !!x; }, sel, re);
const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(900); };

await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(500);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'medicines', 'expiry', 'reports', 'inventory', 'purchases']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'ada@upg.rx'); await p.type('input[type=password]', 'ada-pass-1234');
await click('^Sign in', 'form button');
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);

// ---- the dashboard: a batch below zero, put right ----
await go('#/dashboard');
check('two tills oversold a batch: the dashboard offers to put it right', await until(() => [...document.querySelectorAll('button')].some((x) => /Review and put right/.test(x.innerText))));
await click('Review and put right');
check('the drawer shows both receipts side by side', (await has('[data-testid=stock-conflict]')) && /S-T1-1[\s\S]*S-T2-1/.test(await text('[data-testid=stock-conflict]')), await text('[data-testid=stock-conflict]'));
await click('Reassign batch');
check('…and one tap on "Reassign batch" clears it', await until(() => /Everything is put right/.test(document.querySelector('.modal')?.innerText || '')), (await text('.modal')).slice(0, 200));
await p.keyboard.press('Escape'); await wait(300);

// ---- the till ----
await go('#/pos');
const workers = () => p.workers().length;
const find = async (q) => { await p.click('input.search', { clickCount: 3 }); await p.type('input.search', q); await wait(250); await p.keyboard.press('Enter'); await wait(350); };
await find('zedox');
check('the search runs in a worker beside the page', workers() >= 1, workers());
check('typing part of a name and Enter puts the medicine on the sale', /Zedoxil/.test(await text('.pos-cart')));
const setQty = (v) => p.evaluate((n) => { const i = document.querySelector('.pos-cart input[aria-label=Quantity]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, n); i.dispatchEvent(new Event('input', { bubbles: true })); }, String(v));
await setQty(30); await has('[data-testid=batch-split]');
check('30 of it: 18 from the batch that expires first and 12 from the next', /18 from ZA1.*12 from ZB1/.test(await text('[data-testid=batch-split]')), await text('[data-testid=batch-split]'));
check('…with no reduced price offered, as part of the line has a long expiry', !(await p.$('[data-testid=clearance-offer]')));
await setQty(10); await has('[data-testid=clearance-offer]');
check('10 of it, all expiring in 20 days: 15% off is suggested', /15% off/.test(await text('[data-testid=clearance-offer]')), await text('[data-testid=clearance-offer]'));
const total = () => p.evaluate(() => document.querySelector('.pos-cart').innerText.replace(/,/g, ''));
check('…and the price has not changed by itself', /10000/.test(await total()) && !/8500/.test(await total()));
await click('offer 15% off');
check('a tap gives it', (await has('[data-testid=clearance-given]')) && /8500/.test(await total()));
await p.screenshot({ path: path.join(import.meta.dirname, 'v105-till.png') });

blocked = '/assets/InteractionBadge';
await find('quinac');
check('the internet drops before the AI part ever loaded: the second medicine still goes on the sale', /Zedoxil[\s\S]*Quinacet/.test(await text('.pos-cart')) && !(await p.$('[data-testid=ai-interactions]')));
blocked = '';
await p.evaluate(() => { const l = [...document.querySelectorAll('.cart-line')].find((x) => /Quinacet/.test(x.innerText)); [...l.querySelectorAll('button')].pop().click(); }); await wait(300);
await find('quinac');
check('two medicines: "Check interactions" is there and asks nothing by itself', (await has('[data-testid=ai-interactions]')) && !asked.length);
await click('Check interactions');
check('…a tap shows what the AI knows, marked as automatic', await until(() => /moderate[\s\S]*Automatic check: it can be wrong/.test(document.querySelector('[data-testid=ai-interactions-answer]')?.innerText || '')), await text('[data-testid=ai-interactions-answer]'));
await p.screenshot({ path: path.join(import.meta.dirname, 'v105-check.png') });
check('…and only medicine names were sent', JSON.stringify(asked[0].q) === JSON.stringify({ mode: 'interactions', drugs: ['Zedoxil', 'Quinacet'] }), JSON.stringify(asked[0]?.q));

// ---- Scan Rx: cropped first ----
const pic = path.join(os.tmpdir(), `rx-${process.pid}.png`);
fs.writeFileSync(pic, Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 900); g.fillStyle = '#f00'; g.fillRect(0, 0, 600, 200); g.fillStyle = '#000'; g.font = '40px sans-serif'; g.fillText('Patient: Jane Sample', 20, 100); g.fillText('Zedoxil 500mg x 10', 60, 500); return c.toDataURL('image/png').split(',')[1]; }), 'base64'));
const upload = async () => { const i = await p.waitForSelector('.modal input[type=file]:not([capture])'); await i.uploadFile(pic); };
await click('Scan Rx'); await upload();
check('a prescription photo stops at the box first: nothing is sent', (await has('[data-testid=rx-crop]')) && !asked.some((a) => a.path === '/api/ai/scan'));
check('…and can\'t go on until the person says no patient details are inside', await p.evaluate(() => [...document.querySelectorAll('[data-testid=rx-crop] button')].find((x) => /Read what/.test(x.innerText)).disabled));
await p.screenshot({ path: path.join(import.meta.dirname, 'v105-crop.png') });
await p.click('[data-testid=rx-crop] input[type=checkbox]'); await click('Read what is in the box');
await has('[data-testid=confidence]');
const sent = asked.find((a) => a.path === '/api/ai/scan')?.q || {};
const red = await p.evaluate((src) => new Promise((r) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 1] < 90) n++; r({ n, w: i.width, h: i.height }); }; i.src = src; }), sent.image);
check('only the part in the box was sent: the patient\'s part of the page is not in it', sent.cropped === true && red.n === 0 && red.h < 900, JSON.stringify(red));
const badges = await p.$$eval('[data-testid=confidence]', (l) => l.map((x) => x.innerText));
check('each line shows how sure the reading is', badges.length === 2 && /93%/.test(badges[0]) && /50%/.test(badges[1]), badges.join(' | '));
await p.screenshot({ path: path.join(import.meta.dirname, 'v105-scan.png') });
await click('Add 2 to the sale'); await wait(500);
check('the checked lines go on the sale; nothing is sold', /Zedoxil[\s\S]*Quinacet/.test(await text('.pos-cart')) && !(await p.$('.receipt')));

// ---- the day's allowance used up: the scan waits, and is read later ----
ai = 'busy';
await click('Scan Rx'); await upload(); await has('[data-testid=rx-crop]');
await p.click('[data-testid=rx-crop] input[type=checkbox]'); await click('Read what is in the box');
check('no AI left today (429): the scan waits, with no error, and the till goes on', await until(() => /waiting to be read/.test(document.querySelector('[data-testid=waiting-scans]')?.innerText || '')), await text('.modal'));
const idb = await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
check('the web version keeps it in memory only: no database on the computer', !idb.includes('pharmapos'), idb.join());
ai = 'ok';
await p.keyboard.press('Escape'); await wait(300); await click('Scan Rx');
check('the AI answers again: it is read, and waits for a person to check it', await until(() => /ready to check/.test(document.querySelector('[data-testid=waiting-scans]')?.innerText || '')), await text('.modal'));
await click('Check it'); await click('Add 2 to the sale'); await wait(400); await click('Scan Rx'); await wait(600);
check('…and is gone once its lines are used', !(await p.$('[data-testid=waiting-scans]')));
await p.keyboard.press('Escape'); await wait(300);

// ---- Ctrl+K ----
asked.length = 0;
await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await wait(400);
await p.keyboard.type('zedoxil'); await wait(300);
check('Ctrl+K searches this device at each key and asks no AI', /Zedoxil/.test(await p.evaluate(() => document.activeElement.closest('[role=dialog], .modal-bg, .omni')?.innerText || '')) && !asked.length, asked.length);
ai = 'busy';
await p.keyboard.down('Shift'); await p.keyboard.press('Enter'); await p.keyboard.up('Shift'); await wait(800);
check('Shift+Enter with no AI left: the search on the device stays, no error', asked.some((a) => a.path === '/api/ai/omnibar') && /Zedoxil/.test(await p.evaluate(() => document.activeElement.closest('[role=dialog], .modal-bg, .omni')?.innerText || '')));
ai = 'ok';
await p.evaluate(() => { const i = document.activeElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '? what expires soon'); i.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(200); await p.keyboard.press('Enter');
check('"?" and Enter: the AI opens the page that was meant', await until(() => location.hash.includes('/expiry')), await p.evaluate(() => location.hash));

// ---- long tables ----
await go('#/inventory'); await wait(500);
for (let i = 0; i < 6; i++) { await p.evaluate(() => (document.querySelector('.load-more') || document.querySelector('tbody').lastElementChild).scrollIntoView({ block: 'end', behavior: 'instant' })); await wait(350); }
const rows = await p.evaluate(() => ({ drawn: document.querySelectorAll('tbody tr:not(.vspace)').length, space: document.querySelectorAll('tr.vspace').length, text: document.querySelector('tbody')?.innerText || '' }));
check('over 100 medicines: only the rows near the screen are drawn', rows.space > 0 && rows.drawn < 70, JSON.stringify({ d: rows.drawn, s: rows.space }));
check('…and the end of the list is there when scrolled to', /Filler 269/.test(rows.text), rows.text.slice(-120));

// ---- a payment waiting, and the plan ----
await go('#/sales');
check('Sales History lists the Mobile Money still waiting', (await has('[data-testid=pending-payments]')) && /42,000/.test(await text('[data-testid=pending-payments]')));
await click('Verify payment now');
check('…"Verify payment now" asks the network and says it was paid', await until(() => /Paid[\s\S]*Record it at the till/.test(document.querySelector('[data-testid=pending-payments]')?.innerText || '')), await text('[data-testid=pending-payments]'));
await go('#/settings'); await click('Online & Mobile Money', '.settings-row');
check('Settings shows the plan', (await has('[data-testid=plan-card]')) && (await until(() => /Standard/.test(document.querySelector('[data-testid=plan-card]')?.innerText || ''))), await text('[data-testid=plan-card]'));
await p.evaluate(() => { const i = document.querySelector('[data-testid=plan-card] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '0772 123456'); i.dispatchEvent(new Event('input', { bubbles: true })); });
await wait(200); await click('Renew plan with MTN MoMo');
check('…and a renewal by MoMo is followed until it is paid', await until(() => /Paid, thank you/.test(document.querySelector('[data-testid=plan-card]')?.innerText || ''), 12000), await text('[data-testid=plan-card]'));
await p.screenshot({ path: path.join(import.meta.dirname, 'v105-plan.png') });
check('no errors on any of these pages', !errors.length, errors.join(' | '));

// ---- what the cloud holds: the two correcting movements ----
await wait(2500);
const recs = await owner(`/tenants/${tid}/records?t=movements&q=RB-`);
{ const m = (recs.rows || []).map((x) => x.rec).filter((x) => x.reason === 'reassign'); check('the cloud has two opposite adjustments and the sales as they were', m.length === 2 && m[0].qty + m[1].qty === 0, JSON.stringify(m)); }
fs.rmSync(pic, { force: true });
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
