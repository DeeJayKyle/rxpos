// Shift reports after closing (11 Dec 2026, src/shiftreport.ts): the report opens as a shift closes and stays under
// Shifts (print, PDF). A dispenser can't change their closed shift (the app hides it, the cloud refuses it); a
// pharmacist or an administrator can, with a reason. Fictional data only.   node v99-shift-reports.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 200) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const api = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const until = async (p, fn, ms = 20000, arg) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await wait(300); } return false; };
const push = (tok, changes) => api('/api/sync', { v: 2, deviceId: 'dev-' + Math.random().toString(36).slice(2), since: 0, changes: changes.map((c) => ({ op: crypto.randomUUID(), at: new Date().toISOString(), ...c })) }, tok);

const T = await owner('/tenants', { name: 'Shift Report Pharmacy', admin: { name: 'Ari Admin', email: 'ari@shiftrep.rx', password: 'ari-pass-1234' } });
const tid = T.tenant.id, slug = T.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Report Tabs', price: 1000, cost: 400, reorder: 0 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'R1', expiry: '2030-01-01', cost: 400 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 100, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: new Date().toISOString() } },
] });
await owner('/tenants/' + tid + '/users', { user: { name: 'Dee Dispenser', email: 'dee@shiftrep.rx', role: 'dispenser', password: 'dee-pass-1234' } });
await owner('/tenants/' + tid + '/users', { user: { name: 'Pat Pharmacist', email: 'pat@shiftrep.rx', role: 'pharmacist', password: 'pat-pass-1234' } });
const login = async (email) => (await api('/api/login', { email, password: email.split('@')[0] + '-pass-1234', tenant: slug })).token;
const [dee] = [await login('dee@shiftrep.rx')];

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const signIn = async (email) => {
  const p = await (await b.createBrowserContext()).newPage();
  await p.setViewport({ width: 1366, height: 900 });
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
  await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'shifts', 'settings']) localStorage.setItem('rxpos-tip:' + id, '1'); });
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', email.split('@')[0] + '-pass-1234');
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 20000 });
  await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
  return p;
};
const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(1200); };
const setInput = (p, sel, v) => p.evaluate((s, val) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
const setField = (p, label, v) => p.evaluate((l, val) => { const f = [...document.querySelectorAll('.modal label.field')].find((x) => x.innerText.includes(l)); const i = f.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, label, v);
const click = (p, sel, re) => p.evaluate((s, r) => [...document.querySelectorAll(s)].find((x) => new RegExp(r).test(x.textContent.trim()))?.click(), sel, re);
const modal = (p) => p.evaluate(() => document.querySelector('.modal')?.innerText.replace(/\s+/g, ' ') || '');

// the dispenser opens a shift, sells, and closes it
const p = await signIn('dee@shiftrep.rx');
await go(p, '#/shifts');
await click(p, 'button', 'Start my shift'); await wait(400);
await setInput(p, '.modal input[type=number]', '10000');
await click(p, '.modal button', '^Start shift'); await wait(800);
await go(p, '#/pos');
await setInput(p, '.search-row input', 'Report Tabs'); await wait(300);
await p.evaluate(() => document.querySelector('.product')?.click()); await wait(200);
await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true })));
await until(p, () => /Sale complete/.test(document.querySelector('.modal')?.innerText || ''), 6000);
await p.keyboard.press('Escape'); await wait(300);
await go(p, '#/shifts');
await click(p, 'button', 'Close shift'); await wait(500);
await setField(p, '10,000 ×', '1');
await click(p, '.modal button', '^Close shift$'); await wait(1000);
let m = await modal(p);
check('the report opens by itself as the shift closes', /SHIFT REPORT \(Z\)/.test(m) && /Dee Dispenser/.test(m) && /Counted cash UGX 10,000/.test(m), m.slice(0, 200));
check('…without the expected cash or the difference for a dispenser', !/Expected cash|SHORT|OVER|BALANCED/.test(m));
check('…with Print and Download PDF, and no Edit', /Print/.test(m) && /Download PDF/.test(m) && !/\bEdit\b/.test(m) && /locked/i.test(m));
await p.keyboard.press('Escape'); await wait(300);
check('the closed shift is listed with its report, locked', await p.evaluate(() => { const t = document.querySelector('.page table')?.innerText || ''; return /Report/.test(t) && /Locked/.test(t); }));
await click(p, '.page table button', '^Report'); await wait(400);
check('…and its report opens again later', /SHIFT REPORT \(Z\)/.test(await modal(p)));
await p.keyboard.press('Escape'); await wait(300);
await until(p, () => /^Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 20000);

let shift = (await owner(`/tenants/${tid}/records?t=shifts`)).rows?.map((x) => x.rec).find((s) => s.closedAt);
check('the closed shift keeps its summary in the cloud', shift?.counted === 10000 && shift.summary?.count === 1, JSON.stringify(shift && { counted: shift.counted, count: shift.summary?.count }));
// the dispenser's device tries to change the closed shift anyway
const r = await push(dee, [{ t: 'shifts', id: shift.id, rec: { ...shift, counted: 11000, variance: 0, note: 'changed' } }]);
check('the cloud refuses a dispenser\'s change to their closed shift', r.applied === 0 && r.refused === 1, JSON.stringify(r).slice(0, 200));

// the pharmacist corrects it, with a reason
const ph = await signIn('pat@shiftrep.rx');
await go(ph, '#/shifts');
await click(ph, '.tab', 'All staff'); await wait(500);
check('the pharmacist sees the dispenser\'s shift with an Edit button', await ph.evaluate(() => /Dee Dispenser/.test(document.querySelector('.page table')?.innerText || '') && [...document.querySelectorAll('.page table button')].some((x) => /Edit/.test(x.textContent))));
await click(ph, '.page table button', '^Edit'); await wait(400);
await setField(ph, '1,000 ×', '2');
await setField(ph, 'Why are you changing it?', 'recount with the dispenser');
await click(ph, '.modal button', '^Save changes'); await wait(1000);
m = await modal(ph);
check('the report shows the new count and the edit', /Counted cash UGX 12,000/.test(m) && /Edited by Pat Pharmacist .*recount with the dispenser/.test(m), m.slice(0, 300));
await until(ph, () => /^Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 20000);
shift = (await owner(`/tenants/${tid}/records?t=shifts`)).rows?.map((x) => x.rec).find((s) => s.id === shift.id);
check('the cloud keeps the pharmacist\'s edit with what was there before', shift?.counted === 12000 && shift.edits?.[0]?.counted === 10000 && shift.edits[0].by === 'Pat Pharmacist', JSON.stringify(shift && { counted: shift.counted, edits: shift.edits }));
check('…and the audit log says so', (await owner(`/tenants/${tid}/records?t=audit`)).rows?.some((x) => x.rec?.action === 'Closed shift edited'));
await b.close();

await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
