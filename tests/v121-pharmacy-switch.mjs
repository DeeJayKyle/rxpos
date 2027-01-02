// A device that changes to another pharmacy and back gets everything again (1.63.1; the owner's PC, 2 Jan 2027, showed
// UGX 29,000 and one staff account where the phone had 55,000 and three): what that device itself had sent before the
// change comes back too (the one-time repair: unit-sync-restore.mjs and v44-full-pull.mjs). Today's app run as the Windows app, fictional data only.
//   node v121-pharmacy-switch.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { asDesktopApp, APP_ARGS } from './appmode.mjs';
import { deviceRecords, deviceKv } from './devicedata.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400) : ''}`); };
const call = (p, body, token) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const owner = (p, body) => call('/api/owner' + p, body, ownerKey);
const PW = 'made-up-pass-1', pharmacy = async (name) => (await owner('/tenants', { name, admin: { name: 'Ada Admin', email: 'ada@switch.rx', password: PW } })).tenant;
const A = await pharmacy('Switch East Pharmacy'), B = await pharmacy('Switch West Pharmacy');
for (const t of [A, B]) await owner('/tenants/' + t.id, { features: { catalog: false } });
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [...APP_ARGS, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1'] });
const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: 1366, height: 860 });
await asDesktopApp(p, base);
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await wait(250); } return false; };
const press = (re, root = 'body') => p.evaluate((s, r) => { const x = [...([...document.querySelectorAll(r)].at(-1)?.querySelectorAll('button') || [])].find((e) => e.offsetWidth && !e.disabled && new RegExp(s).test(e.textContent.trim())); x?.click(); return !!x; }, re.source ?? re, root);
const cfg = () => deviceKv(p, 'sync');
const ids = async (t) => (await deviceRecords(p)).filter((x) => x.t === t).flatMap((x) => x.rs).map((r) => r.id).sort();
const signIn = async (T) => {
  await p.waitForSelector('input[type=password]', { timeout: 20000 }); await wait(400);
  await p.evaluate((w) => { const set = (sel, v) => { const i = document.querySelector(sel); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); }; set('input[autocomplete=username]', 'ada@switch.rx'); set('input[type=password]', w); }, PW);
  await press(/^Sign in/);
  await until(() => p.evaluate((n) => { const x = [...document.querySelectorAll('.pharmacy-choice')].find((e) => e.innerText.includes(n)); x?.click(); return !!x; }, T.name), 8000);
  await until(async () => { await press(/^Switch to/); return p.evaluate(() => !!document.querySelector('.sidebar')); });
  const was = (await cfg()).lastSync;
  return until(async () => { const c = await cfg(); return c.tenant === T.id && c.lastSync && (c.lastSync !== was || !was) && !c.fullInProgress; });
};
const signOut = async () => { await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('button[title="Log out"]')?.click()); await wait(700); await press(/^Sign out/, '.modal, .dialog'); await p.waitForSelector('input[type=password]', { timeout: 15000 }); };

await p.goto(base + '/', { waitUntil: 'networkidle2' });
check('the device holds the first pharmacy', await signIn(A), await cfg());
// made on this device: sent under its own device id, as the app does
const token = (await call('/api/login', { email: 'ada@switch.rx', password: PW, tenant: A.slug })).token, dev = (await cfg()).deviceId, at = new Date().toISOString();
const ch = (t, id, rec) => ({ op: crypto.randomUUID(), t, id, at, rec: { id, ...rec, updatedAt: at } });
const sent = await call('/api/sync', { v: 2, deviceId: dev, since: 0, changes: [
  ch('sales', 'own-sale', { number: 'R-OWN-1', date: at, type: 'retail', branchId: 'main', items: [], subtotal: 26000, discount: 0, tax: 0, total: 26000, paid: 26000, payment: 'Cash', status: 'completed', customerId: 'walk-in' }),
  ch('users', 'own-user', { name: 'Ben Added Here', email: 'ben@switch.rx', role: 'cashier', active: true }),
] }, token);
check('a sale and a staff member go up from this device', sent.applied === 2, sent);
const other = await call('/api/sync', { v: 2, deviceId: 'dev-phone', since: 0, changes: [ch('sales', 'phone-sale', { number: 'R-PHONE-1', date: at, type: 'retail', branchId: 'main', items: [], subtotal: 29000, discount: 0, tax: 0, total: 29000, paid: 29000, payment: 'Cash', status: 'completed', customerId: 'walk-in' })] }, token);
check('…and another sale from a phone', other.applied === 1, other);

await signOut();
check('it changes to the second pharmacy', await signIn(B), await cfg());
check('…with nothing of the first', !(await ids('sales')).length);
await signOut();
check('back at the first pharmacy', await signIn(A), await cfg());
const back = await until(async () => (await ids('sales')).join() === 'own-sale,phone-sale', 12000);
check('…the sale this device made itself is there again, beside the phone\'s', back, await ids('sales'));
check('…and the staff member added on it', (await ids('users')).includes('own-user'), await ids('users'));
await b.close(); for (const t of [A, B]) await owner('/tenants/' + t.id + '/delete', { confirm: t.slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
