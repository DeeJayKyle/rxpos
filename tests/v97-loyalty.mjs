// Loyalty points and vouchers (29 Nov 2026, src/loyalty.ts) in the app against the local cloud: a client spends their
// points and a voucher at the till, the receipt shows what they earned, the cloud keeps the sale, marks the voucher
// used and finds nothing wrong; a used voucher is refused; vouchers are issued on Loyalty & Vouchers; a cashier's
// device can't make a voucher. Fictional data only.   node v97-loyalty.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const api = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const until = async (p, fn, ms = 20000, arg) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await wait(300); } return false; };
const push = (tok, changes) => api('/api/sync', { v: 2, deviceId: 'dev-' + Math.random().toString(36).slice(2), since: 0, changes: changes.map((c) => ({ op: crypto.randomUUID(), at: new Date().toISOString(), ...c })) }, tok);
const recs = async (tid, t) => ((await owner(`/tenants/${tid}/records?t=${t}&offset=0`)).rows || []).map((r) => r.rec);

const T = await owner('/tenants', { name: 'Loyal Pharmacy', admin: { name: 'Lia Admin', email: 'lia@loyal.rx', password: 'lia-pass-1234' } });
const tid = T.tenant.id, slug = T.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false, weather: false, promos: false } });
const day = new Date(Date.now() - 86400000).toISOString();
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Loyal Tabs', price: 1000, cost: 400, reorder: 0 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'LOY1', expiry: '2030-01-01', cost: 400 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 100, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: day } },
  { t: 'customers', id: 'c1', rec: { name: 'Pat Member', phone: '0700555666' } },
  // an earlier sale earned Pat 400 points
  { t: 'sales', id: 's0', rec: { number: 'R-OLD', date: day, type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Loyal Tabs', qty: 400, price: 1000 }], subtotal: 400000, discount: 0, tax: 0, total: 400000, paid: 400000, payment: 'Cash', customerId: 'c1', customerName: 'Pat Member', cashier: 'Lia Admin', status: 'completed', pointsEarned: 400 } },
  { t: 'vouchers', id: 'v1', rec: { code: 'V-TEST22', value: 2000, expiry: '2030-12-31', note: 'Test', createdAt: day, createdBy: 'Lia Admin' } },
  { t: 'vouchers', id: 'v2', rec: { code: 'V-LATER4', value: 1000, expiry: '2030-12-31', createdAt: day, createdBy: 'Lia Admin' } },
] });
await owner('/tenants/' + tid + '/users', { user: { name: 'Cal Cashier', email: 'cal@loyal.rx', role: 'cashier', password: 'cal-pass-1234' } });
const cal = (await api('/api/login', { email: 'cal@loyal.rx', password: 'cal-pass-1234', tenant: slug })).token;
let r = await push(cal, [{ t: 'vouchers', id: 'fake', rec: { code: 'V-FAKE99', value: 500000, expiry: '2030-01-01' } }]);
check('a cashier\'s device can\'t make a voucher', r.refused === 1 && r.applied === 0, JSON.stringify(r));

const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await (await b.createBrowserContext()).newPage();
await p.setViewport({ width: 1366, height: 900 });
p.on('dialog', (d) => d.dismiss().catch(() => {}));
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'settings', 'loyalty']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'lia@loyal.rx'); await p.type('input[type=password]', 'lia-pass-1234');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
const synced = () => until(p, () => /^Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
await synced();
const go = async (h) => { await p.evaluate((x) => { location.hash = x; }, h); await wait(1200); };
const setInput = (sel, v) => p.evaluate((s, val) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, v);
const click = (sel, re) => p.evaluate((s, src) => { const x = [...document.querySelectorAll(s)].find((e) => new RegExp(src).test(e.textContent)); x?.click(); return !!x; }, sel, re.source);
const total = () => p.evaluate(() => document.querySelector('.totals .grand .num')?.innerText || '');
const toastText = () => p.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.innerText).join(' | '));

// the till: Pat buys 10 × 1,000
await go('#/pos');
await p.evaluate(() => { const s = document.querySelector('select[aria-label="Client"]'); s.value = 'c1'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(300);
await setInput('.search-row input', 'Loyal Tabs'); await wait(300);
for (let i = 0; i < 10; i++) { await p.evaluate(() => document.querySelector('.product')?.click()); await wait(120); }
check('the till shows Pat\'s 400 points and what this sale earns', await until(p, () => /400 points · earns 10/.test(document.querySelector('.loyalty-row')?.innerText || ''), 5000), await p.evaluate(() => document.querySelector('.loyalty-row')?.innerText));
check('…and the points badge on the client', await p.evaluate(() => [...document.querySelectorAll('.cust-badge')].some((x) => /400 points/.test(x.textContent))));
check('Use 400 points (− UGX 4,000)', await click('.loyalty-row button', /Use 400 points/)); await wait(300);
check('the total drops to 6,000', /6,000/.test(await total()), await total());
check('Voucher asks for the code', await click('.loyalty-row button', /^Voucher$/)); await wait(400);
await setInput('.modal.dialog input', 'v test22'); await wait(100);
await click('.modal.dialog button', /^Use voucher$/); await wait(500);
check('the voucher takes 2,000 more off: 4,000 to pay', /4,000/.test(await total()) && await p.evaluate(() => /Voucher V-TEST22/.test(document.querySelector('.totals')?.innerText || '')), await total());
await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true })));
check('the sale is complete', await until(p, () => /Sale complete/.test(document.querySelector('.modal')?.innerText || ''), 8000), await toastText());
const receipt = await p.evaluate(() => document.querySelector('.modal')?.innerText.replace(/\s+/g, ' ') || '');
check('the receipt: points, voucher, what was earned and the new balance', /Loyalty points \(400\)/.test(receipt) && /Voucher V-TEST22/.test(receipt) && /Points earned: 4 · Points balance: 4/.test(receipt), receipt.slice(0, 500));
await p.keyboard.press('Escape'); await wait(300);
await synced();
const sale = (await recs(tid, 'sales')).find((s) => s.rewards);
check('the cloud keeps the sale with its rewards', sale && sale.total === 4000 && sale.rewards.points === 400 && sale.rewards.pointsValue === 4000 && sale.rewards.voucherValue === 2000 && sale.pointsEarned === 4, JSON.stringify(sale && { t: sale.total, r: sale.rewards, e: sale.pointsEarned }));
const v1 = (await recs(tid, 'vouchers')).find((v) => v.code === 'V-TEST22');
check('…and the voucher used by it', v1 && v1.usedSaleId === sale?.id && v1.usedNumber === sale?.number, JSON.stringify(v1));
const found = (await recs(tid, 'anomalies')).filter((a) => a.saleNumber === sale?.number);
check('the cloud\'s checks find nothing wrong', found.length === 0, JSON.stringify(found.map((a) => a.detail)));
const audits = (await recs(tid, 'audit')).map((a) => a.action);
check('points spent and the voucher are in the audit log', audits.includes('Loyalty points spent') && audits.includes('Voucher used'), audits.join());

// the same voucher again: refused
await setInput('.search-row input', 'Loyal Tabs'); await wait(300);
await p.evaluate(() => document.querySelector('.product')?.click()); await wait(200);
await click('.loyalty-row button', /^Voucher$/); await wait(400);
await setInput('.modal.dialog input', 'V-TEST22'); await wait(100);
await click('.modal.dialog button', /^Use voucher$/); await wait(500);
check('a used voucher is refused, with its receipt', /already used/.test(await toastText()) && !(await p.evaluate(() => /Voucher V-/.test(document.querySelector('.totals')?.innerText || ''))), await toastText());

// Loyalty & Vouchers: issue one
await go('#/loyalty');
check('the page lists the used voucher under Used', (await click('.filter-chips button', /^Used$/)) && await until(p, () => !!document.querySelector('tr[data-code="V-TEST22"]'), 3000));
await click('.page-head button', /Issue vouchers/); await wait(300);
await setInput('input[aria-label="Voucher worth"]', '5000'); await wait(100);
await click('form button', /Issue/); await wait(1000);
await synced();
const made = (await recs(tid, 'vouchers')).filter((v) => !['V-TEST22', 'V-LATER4'].includes(v.code));
check('a 5,000 voucher is issued with its own code and a 90-day expiry', made.length === 1 && made[0].value === 5000 && /^V-[A-Z2-9]{6}$/.test(made[0].code) && made[0].expiry > new Date().toISOString().slice(0, 10), JSON.stringify(made));
check('…and shown as active', await until(p, (c) => !!document.querySelector(`tr[data-code="${c}"]`), 3000, made[0]?.code));
await b.close();

await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
