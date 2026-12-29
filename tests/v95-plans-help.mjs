// From the UgaPOS / POSCream review (29 Nov 2026), against the local cloud: the owner keeps each pharmacy's plan and
// paid-until date and the support details; administrators see a renewal notice (never a lock); Get help shows WhatsApp
// support and searchable questions; the evening summary has a short SMS; Reports has a balance sheet and a cash flow
// statement. Fictional data only.   node v95-plans-help.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const recs = async (tid, t) => ((await owner(`/tenants/${tid}/records?t=${t}&offset=0`)).rows || []).map((r) => r.rec);
const until = async (p, fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(300); } return false; };
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
const day = (n) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10); // Uganda's date
// a moment a little earlier today, but never before Uganda's midnight: the cloud's evening summary counts Uganda's day,
// so just after 21:00 UTC a time '14 minutes ago' was yesterday's (CI, 1 Dec 2026)
const earlierToday = (d) => new Date(Math.max(Date.now() - d * 864e5, Date.parse(day(0) + 'T00:00:00+03:00') + 1000)).toISOString();
const errors = [];

const t = await owner('/tenants', { name: 'Renewal Test Pharmacy', admin: { name: 'Rita Admin', email: 'rita@renew.rx', password: 'rita-pass-1234' } });
const slug = t.tenant.slug, tid = t.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Sample Tabs 500mg', form: 'Tablets', unit: 'Tablet', price: 1000, cost: 600, reorder: 5 } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'ST1', expiry: day(400), cost: 600 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 100, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: ago(20) } },
  { t: 'movements', id: 'm2', rec: { productId: 'p1', qty: -10, type: 'Sale', ref: 'R1', batchId: 'b1', branchId: 'main', date: earlierToday(0.01) } },
  { t: 'sales', id: 's1', rec: { number: 'R1', date: earlierToday(0.01), type: 'retail', branchId: 'main', items: [{ id: 'p1', name: 'Sample Tabs 500mg', qty: 10, price: 1000, cost: 600 }], subtotal: 10000, discount: 0, tax: 0, total: 10000, paid: 10000, payment: 'Cash', user: 'Rita Admin' } },
  { t: 'loans', id: 'l1', rec: { lender: 'Test Bank', date: earlierToday(0.02), amount: 50000, interestRate: 0, bankId: 'cash-drawer' } },
  { t: 'settings', id: 'settings', rec: { name: 'Renewal Test Pharmacy', summaryPhones: '0772 123 456, 0701 234 567' } },
] });
await owner('/tenants/' + tid + '/users', { user: { name: 'Paul Pharmacist', email: 'paul@renew.rx', role: 'pharmacist', password: 'paul-pass-1234' } });

// ---------- the owner: support details and the plan ----------
const sup = await owner('/support', { phone: '+256 700 000 001', email: 'help@renew.example', hours: 'Mon to Sat, 8 am to 8 pm', remote: true, secret: 'x' });
check('the owner saves the support details (only the known fields)', sup.support?.phone === '+256 700 000 001' && sup.support.email === 'help@renew.example' && !('secret' in sup.support), JSON.stringify(sup));
const pub = await fetch(base + '/api/support').then((r) => r.json());
check('anyone can read the support details, without signing in', pub.support?.phone === '+256 700 000 001' && pub.support.hours === 'Mon to Sat, 8 am to 8 pm', JSON.stringify(pub));
const saved = await owner('/tenants/' + tid, { plan: { name: 'Pharmacy', price: 550000, currency: 'ugx', period: 'year', paidUntil: day(7), contactPhone: '0772 123 456', contactEmail: 'rita@renew.rx', junk: 1 } });
check('the owner saves the plan: cleaned, with its paid-until date', saved.tenant?.plan?.paidUntil === day(7) && saved.tenant.plan.currency === 'UGX' && !('junk' in saved.tenant.plan), JSON.stringify(saved.tenant?.plan || saved));
const list = await owner('/tenants');
check('the pharmacy list carries the plan', list.tenants?.find((x) => x.id === tid)?.plan?.name === 'Pharmacy');
const lic = (await recs(tid, 'license'))[0];
check('the plan reaches the pharmacy in its licence record', lic?.plan?.paidUntil === day(7) && lic.plan.price === 550000, JSON.stringify(lic?.plan));
const ren = await owner('/renewals');
const mine = (ren.reminders || []).find((r) => r.tenant === tid);
check('tonight\'s renewal reminders (preview): this pharmacy, 7 days left, with how to reach support', mine?.daysLeft === 7 && /paid until/.test(mine.message) && /\+256 700 000 001/.test(mine.message) && mine.emailed === false, JSON.stringify(ren).slice(0, 300));
const cleared = await owner('/tenants/' + tid, { plan: null });
check('a plan can be cleared', cleared.tenant?.plan === null, JSON.stringify(cleared.tenant?.plan));
await owner('/tenants/' + tid, { plan: { name: 'Pharmacy', price: 550000, paidUntil: day(-3) } });

// ---------- the evening SMS ----------
{
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'rita@renew.rx', password: 'rita-pass-1234' }) }).then((x) => x.json());
  const sum = await fetch(base + '/api/summary', { headers: { Authorization: 'Bearer ' + r.token } }).then((x) => x.json());
  check('the evening summary has a short SMS for the phones in Settings', /^Renewal Test Pharmacy \d{2}\/\d{2}\/\d{4}\. Sales UGX 10,000 \(1\)\. Profit UGX 4,000/.test(sum.smsText || '') && sum.smsText.length <= 306 && JSON.stringify(sum.phones) === '["256772123456","256701234567"]', JSON.stringify(sum).slice(0, 300));
  const sent = await fetch(base + '/api/summary', { method: 'POST', headers: { Authorization: 'Bearer ' + r.token, 'Content-Type': 'application/json' }, body: '{}' }).then((x) => x.json());
  check('sending it now without SMS keys says so instead of failing', sent.smsSent === 0 && /not set up/i.test(sent.smsError || ''), JSON.stringify(sent).slice(0, 200));
}

// ---------- in the app ----------
const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const signIn = async (email, pw) => {
  const p = await (await b.createBrowserContext()).newPage();
  await p.emulateTimezone('Africa/Kampala'); // a pharmacy's device: the renewal days count from Uganda's date
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
  await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'sales', 'reorder', 'reports', 'settings']) localStorage.setItem('rxpos-tip:' + id, '1'); });
  await p.type('input[autocomplete=username]', email); await p.type('input[type=password]', pw);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 20000 });
  await until(p, () => /^Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
  return p;
};
const go = (p, hash) => p.evaluate((h) => { location.hash = h; }, hash).then(() => wait(1200));
const clickText = (p, sel, re) => p.evaluate((s, src) => { const el = [...document.querySelectorAll(s)].find((x) => new RegExp(src).test(x.textContent.trim())); el?.click(); return !!el; }, sel, re.source);
try {
  const A = await signIn('rita@renew.rx', 'rita-pass-1234');
  await go(A, '#/');
  const shown = await until(A, () => /was due for renewal 3 days ago/.test(document.querySelector('.plan-notice')?.innerText || ''), 15000);
  check('an administrator sees the renewal notice, and that everything keeps working', shown && /Everything keeps working/.test(await A.evaluate(() => document.querySelector('.plan-notice').innerText)));
  await go(A, '#/pos');
  check('the notice stays off the till', !(await A.$('.plan-notice')));
  await go(A, '#/'); await clickText(A, '.plan-notice button', /^Later$/); await wait(300);
  check('"Later" hides it on this device for today', !(await A.$('.plan-notice')));

  await go(A, '#/help');
  await until(A, () => !!document.querySelector('.help-page a[href^="https://wa.me/256700000001"]'), 10000);
  const wa = await A.evaluate(() => document.querySelector('.help-page a[href^="https://wa.me/"]')?.href || '');
  check('Get help: WhatsApp support to the owner\'s number, saying who and which version', /^https:\/\/wa\.me\/256700000001\?text=/.test(wa) && /Rita%20Admin/.test(wa) && /Renewal%20Test%20Pharmacy/.test(wa) && !/Sample/.test(wa), wa);
  check('Get help: call, email, hours and how to share the screen', await A.evaluate(() => { const x = document.querySelector('.help-page').innerText; return /Call \+256700000001/.test(x) && /help@renew\.example/.test(x) && /Mon to Sat/.test(x) && /AnyDesk/.test(x); }));
  await A.type('.help-page input[type=search]', 'cash drawer'); await wait(300);
  const faq = await A.evaluate(() => [...document.querySelectorAll('.help-page .faq summary')].map((s) => s.textContent));
  check('Get help: the questions can be searched', faq.length >= 1 && faq.length <= 3 && faq.some((q) => /cash drawer/i.test(q)), JSON.stringify(faq));

  await go(A, '#/reports'); await clickText(A, '.report-groups button', /^Money$/); await wait(300);
  await clickText(A, '.tab, [role=tab]', /^Balance sheet$/); await wait(800);
  const bs = await A.evaluate(() => document.querySelector('.statement')?.innerText.replace(/\s+/g, ' ') || '');
  check('Reports → Balance sheet: cash, stock at cost, the loan and the owner\'s equity', /Balance sheet/.test(bs) && /Cash and bank UGX 60,000/.test(bs) && /Stock at cost \(not expired\) UGX 54,000/.test(bs) && /Loans still to repay UGX 50,000/.test(bs) && /Owner's equity \(assets less liabilities\) UGX 64,000/.test(bs), bs);
  await clickText(A, '.tab, [role=tab]', /^Cash flow$/); await wait(800);
  const cf = await A.evaluate(() => document.querySelector('.statement')?.innerText.replace(/\s+/g, ' ') || '');
  check('Reports → Cash flow: sales and the loan, from start to end', /Sales received UGX 10,000/.test(cf) && /Loans received UGX 50,000/.test(cf) && /Cash and bank at the end UGX 60,000/.test(cf), cf);
  check('both statements have the PDF button', !!(await A.$('.page-head button[title="Download as PDF"]')));
  await A.browserContext().close();

  const P = await signIn('paul@renew.rx', 'paul-pass-1234');
  await go(P, '#/'); await wait(1500);
  check('staff who do not manage the pharmacy do not see the renewal notice', !(await P.$('.plan-notice')));
  await go(P, '#/help'); await wait(800);
  check('everyone can open Get help', !!(await P.$('.help-page')));
  await P.browserContext().close();
} finally { await b.close(); }

check('no page errors', !errors.length, errors.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
