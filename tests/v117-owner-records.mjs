// The Owner Console's own records (1.59): two-step sign-in, the log, a copy before every erase and putting it back,
// payments with receipts, cloud use per pharmacy, and kept counts on the front page. Made-up pharmacies.
//   node v117-owner-records.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { totpAt } from '../worker/twostep.ts';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400) : ''}`); };
const call = async (path, body, key) => { const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}), 'X-Owner-Approved': 'yes' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const owner = (p, body, key = ownerKey) => call('/api/owner' + p, body, key);
const PASS = 'made-up-owner-pass-1';
const before = await owner('/account');
const A = (await owner('/tenants', { name: 'Badger Records Pharmacy', slug: 'badger-records', admin: { name: 'Bea', email: 'bea@badger.rx', password: 'made-up-pass-1' } })).tenant;
const T = `/tenants/${A.id}`;
const many = Array.from({ length: 1200 }, (_, i) => ({ t: 'customers', id: 'c' + i, rec: { name: 'Client ' + i } }));
for (let i = 0; i < many.length; i += 400) await owner(T + '/records', { records: many.slice(i, i + 400) });
await owner(T + '/records', { records: [{ t: 'products', id: 'p1', rec: { name: 'Pretendol', price: 1000 } }, { t: 'movements', id: 'm1', rec: { product: 'p1', batch: 'b1', branchId: 'main', qty: 7, date: '2026-12-01T08:00:00.000Z' } }] });
const total = async (t) => (await owner(`${T}/records?t=${t}`)).total;
const copy = async (reason) => { let b = await owner(T + '/backup', { reason }); const pages = [b]; while (!b.done && !b.error) { b = await owner(T + '/backup', { id: b.id }); pages.push(b); } return { ...b, pages }; };
const putBack = async (id, confirm = A.slug) => { let part = 0, written = 0, r; do { r = await owner(`/backups/${id}/restore`, { confirm, part, run: 'r' + id }); if (r.error) return r; written += r.written; part++; } while (!r.done); return { ...r, written }; };

// ---- a copy before an erase
const bare = await owner(T + '/reset', { confirm: A.slug });
check('erasing without a copy is refused, and nothing is erased', bare.status === 428 && (await total('customers')) >= 1200, bare);
const half = await owner(T + '/backup', { reason: 'reset' });
check('a copy of a big pharmacy comes in pages', !half.done && half.records === 1000, half);
check('…an unfinished copy does not count', (await owner(T + '/reset', { confirm: A.slug, backup: half.id })).status === 428);
const c1 = await copy('reset');
check('…and is finished with every record', c1.done && c1.records >= 1203, c1);
const other = (await owner('/tenants', { name: 'Weasel Records Pharmacy', slug: 'weasel-records', admin: { name: 'Wes', email: 'wes@weasel.rx', password: 'made-up-pass-1' } })).tenant;
check('another pharmacy\'s copy does not count', (await owner(`/tenants/${other.id}/reset`, { confirm: 'weasel-records', backup: c1.id })).status === 428);
const wiped = await owner(T + '/reset', { confirm: A.slug, keepMedicines: false, backup: c1.id });
check('with its copy made, the data is erased', wiped.ok && (await total('movements')) === 0 && (await total('products')) === 0, wiped);
await owner(T + '/records', { t: 'customers', id: 'later', rec: { name: 'Came later' } });
check('a copy needs the web address typed', (await putBack(c1.id, 'wrong')).status === 400);
const back = await putBack(c1.id);
check('the copy is put back: clients, medicines and stock', (await total('movements')) === 1 && (await total('products')) === 1 && (await owner(`${T}/records?t=customers&q=Client 1199`)).total === 1, back);
check('…what was added since stays', (await owner(`${T}/records?t=customers&q=Came later`)).total === 1);
const staff = await call('/api/login', { email: 'bea@badger.rx', password: 'made-up-pass-1', tenant: A.slug });
const pull = await call('/api/sync', { deviceId: 'dev-117', since: 0, changes: [], all: true, limit: 2000, client: { build: 1, version: '1.59.0', platform: 'web' } }, staff.token);
check('…and a device receives it', JSON.stringify(pull).includes('Pretendol'), Object.keys(pull));
const again = await copy('asked'), nothing = await putBack(again.id);
check('putting back an unchanged copy writes nothing', nothing.done && nothing.written === 0, nothing);

// ---- a deleted pharmacy
await owner(`/tenants/${other.id}/records`, { records: [{ t: 'products', id: 'w1', rec: { name: 'Weaselol' } }] });
let w = await owner(`/tenants/${other.id}/backup`, { reason: 'delete' }); while (!w.done) w = await owner(`/tenants/${other.id}/backup`, { id: w.id });
await owner(`/tenants/${other.id}/delete`, { confirm: 'weasel-records', backup: w.id });
check('a deleted pharmacy\'s copy is listed as deleted', (await owner('/backups')).backups.some((b) => b.id === w.id && !b.here));
const again2 = await owner(`/backups/${w.id}/restore`, { confirm: 'weasel-records', part: 0 });
const W = await owner('/tenants/weasel-records');
check('…and can come back, suspended', again2.done && W.tenant?.status === 'suspended' && W.tables.some((t) => t.t === 'products'), again2);
await owner('/tenants/weasel-records/delete', { confirm: 'weasel-records' });
await owner('/tenants', { name: 'New Weasel', slug: 'weasel-records', admin: { name: 'New', email: 'new@weasel.rx', password: 'made-up-pass-1' } });
check('a new pharmacy at that address never gets the old one\'s records', (await owner(`/backups/${w.id}/restore`, { confirm: 'weasel-records', part: 0 })).status === 409);

// ---- payments
await owner(T, { plan: { name: 'Premium', price: 300000, currency: 'UGX', period: 'month', paidUntil: '2030-01-31' } });
const pid = crypto.randomUUID(), pay = { id: pid, amount: 300000, currency: 'UGX', method: 'Bank', note: 'slip 9', extend: true };
const [p1, p2] = await Promise.all([owner(T + '/payments', pay), owner(T + '/payments', pay)]);
check('a payment moves the plan on by its period', (await owner(T)).tenant.plan.paidUntil === '2030-02-28', [p1, p2]);
check('…sent twice, it is one payment', p1.payment?.receipt === p2.payment?.receipt && (await owner(T + '/payments')).payments.length === 1, [p1, p2]);
const p3 = await owner(T + '/payments', { id: crypto.randomUUID(), amount: 5000, method: 'Cash', extend: false });
check('…the next has the next receipt number, and can leave the date alone', /^RX-\d{6}$/.test(p3.payment?.receipt) && Number(p3.payment.receipt.slice(3)) === Number(p1.payment.receipt.slice(3)) + 1 && p3.plan.paidUntil === '2030-02-28', p3);
check('no amount, or a date to come, is refused', (await owner(T + '/payments', { amount: 0 })).status === 400 && (await owner(T + '/payments', { amount: 5, date: '2099-01-01' })).status === 400);
check('cancelling needs a reason', (await owner(`${T}/payments/${pid}/void`, { reason: ' ' })).status === 400);
const gone = await owner(`${T}/payments/${pid}/void`, { reason: 'typed twice' });
check('…and takes the date back, keeping the line', gone.payment?.status === 'CANCELLED' && gone.plan.paidUntil === '2030-01-31', gone);
check('the pharmacy sees them on its own page', (await call('/api/billing', undefined, staff.token)).invoices?.some((i) => i.receipt === p3.payment.receipt && i.method === 'Cash'));
const kept = (await owner('/backup?part=meta')).invoices || [];
check('the nightly backup has them', kept.some((i) => i.id === pid));
await owner(`${T}/payments/${p3.payment.id}/void`, { reason: 'to see it restored' });
const restored = await owner('/restore', { confirm: 'RESTORE', part: 'invoices', rows: kept.filter((i) => i.tenant === A.id) });
const list = (await owner(T + '/payments')).payments;
check('…and restoring it brings them back as they were', restored.ok && list.length === 2 && list.find((i) => i.id === p3.payment.id)?.status !== 'CANCELLED' && list.find((i) => i.id === pid)?.status === 'CANCELLED', [restored, list]);

// ---- the log
await owner(T + '/records', { t: 'products', id: 'p1', rec: { name: 'Pretendol', price: 2000 } });
await owner(T + '/users', { user: { name: 'Nell', email: 'nell@badger.rx', role: 'cashier', password: 'secret-word-77' } });
await owner(T + '/secrets', { AT_API_KEY: 'sms-key-never-shown' });
const log = (await owner('/log?tenant=' + A.id)).rows, said = log.map((r) => r.action).join('\n'), all = JSON.stringify(log);
check('what was done is in the log', ['Data erased', 'Copy made', 'Copy put back', 'Plan changed', 'Payment recorded', 'Payment cancelled', 'Record changed', 'Person added'].every((a) => said.includes(a)), said);
check('…a changed record with how it was', JSON.parse(log.find((r) => r.action === 'Record changed')?.before || '{}').price === 1000);
check('…never a password or a key', !/secret-word-77|sms-key-never-shown|"hash"/.test(all));
check('…refused and read requests are not in it', log.filter((r) => r.action === 'Data erased').length === 1);

// ---- kept counts and cloud use
const count = async (q = '') => (await owner('/tenants' + q)).tenants.find((t) => t.id === A.id).stats;
const s1 = await count(); await owner(T + '/records', { t: 'products', id: 'p2', rec: { name: 'Second' } });
const s2 = await count(), s3 = await count('?fresh=1');
check('the front page keeps its counts, and Refresh counts again', s2.products === s1.products && s2.countedAt === s1.countedAt && s3.products === s1.products + 1, [s1, s2, s3]);
check('…the last activity is always the newest', s2.lastActivity > s1.lastActivity, [s1.lastActivity, s2.lastActivity]);
await Promise.all(Array.from({ length: 120 }, () => call('/api/config', undefined, staff.token))); await wait(800);
const use = await owner('/usage'), mine = use.rows?.filter((r) => r.tenant === A.id).reduce((a, r) => a + r.n, 0);
check('each pharmacy\'s requests are counted, about', mine >= 20 && mine <= 400 && use.limit === 100000, mine);

// ---- two-step sign-in
await owner('/account', { password: PASS, ...(before.hasPassword ? { current: ownerKey } : {}) });
const start = await owner('/account/two-step', { start: true });
const now = () => Math.floor(Date.now() / 30000);
check('a wrong first code does not switch it on', (await owner('/account/two-step', { enable: '000000' })).status === 400 && !(await owner('/account')).twoStep);
const on = await owner('/account/two-step', { enable: await totpAt(start.secret, now()) });
check('two-step is on, with ten recovery codes', on.enabled && on.recovery?.length === 10, on);
const first = await call('/api/owner-auth/login', { password: PASS });
check('the password alone opens nothing', first.token?.startsWith('h.') && (await owner('/tenants', undefined, first.token)).status === 401, first);
check('a used code is not taken again', (await call('/api/owner-auth/code', { token: first.token, code: await totpAt(start.secret, now() - 1) })).status === 400);
const rec = await call('/api/owner-auth/code', { token: first.token, code: on.recovery[0] });
check('a recovery code signs in', rec.token?.startsWith('o.') && (await owner('/account', undefined, rec.token)).codesLeft === 9, rec);
check('…once', !(await call('/api/owner-auth/code', { token: first.token, code: on.recovery[0] })).token);
check('switching it off asks for a code', (await owner('/account/two-step', { disable: 'off' }, rec.token)).status === 400);
check('the master key needs no code', (await call('/api/owner-auth/login', { password: ownerKey })).token?.startsWith('o.'));
check('a made-up half pass is refused', (await call('/api/owner-auth/code', { token: 'h.abc.def', code: '123456' })).status === 401);

// ---- on the screen
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 850 });
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const text = (sel = 'body') => p.evaluate((s) => [...document.querySelectorAll(s)].at(-1)?.innerText || '', sel);
const until = async (re, sel) => { for (let i = 0; i < 50; i++) { if (re.test(await text(sel))) return true; await wait(200); } return false; };
const press = async (re, root = 'body') => { const ok = await p.evaluate((re, root) => { const b = [...([...document.querySelectorAll(root)].at(-1)?.querySelectorAll('button') || [])].find((x) => x.offsetWidth && !x.disabled && new RegExp(re).test(x.innerText.trim())); b?.click(); return !!b; }, re, root); await wait(350); return ok; };
await p.goto(base + '/?app=1#/owner', { waitUntil: 'domcontentloaded' }); await until(/Owner password/);
await p.type('input[type=password]', PASS); await press('^Sign in');
check('the console asks for the code after the password', await until(/code from the authenticator app/));
await p.type('.otp-input', on.recovery[1]); await press('^Continue');
check('…and opens with it', await until(/Badger Records/), await text());
await press('^Activity'); check('Activity lists what was done', (await until(/Data erased/)) && /recovery code/.test(await text()), await text());
await press('^Cloud use'); check('Cloud use names the pharmacy', await until(/Badger Records/, '.table-wrap'), await text());
await press('^Copies'); check('Copies shows why each was made', await until(/before erasing data/), await text());
await p.goto(base + `/?app=1#/owner?p=${A.id}`); await until(/Payments for RxPOS/);
await press('^Record a payment'); await press('^Record payment', '.modal');
check('a payment is recorded from the page', (await until(/Premium|Receipt/)) && (await owner(T + '/payments')).payments.length === 3, await text('.modal'));
check('…and the plan shows the new date, so saving it keeps it', (await until(/2030/)) && (await owner(T)).tenant.plan.paidUntil === '2030-02-28');
await p.goto(base + `/?app=1#/owner?p=${A.id}&tab=danger`); await until(/Reset data/);
await press('^Reset data'); await p.type('.modal input:not([type=checkbox])', A.slug); await press('^Erase data', '.modal'); await until(/records erased/);
check('Reset data on the page makes its copy first', (await total('customers')) === 0 && (await owner('/backups?tenant=' + A.id)).backups.filter((b) => /erasing/.test(b.reason)).length === 2);
await p.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true });
for (const v of ['?view=log', '?view=usage', '?view=copies', `?p=${A.id}`, `?p=${A.id}&tab=danger`, `?p=${A.id}&tab=activity`]) {
  await p.goto(base + '/?app=1#/owner' + v); await wait(900);
  const over = await p.evaluate(() => [...document.querySelectorAll('.page button, .page input, .page select, .page h3')].filter((x) => x.offsetWidth && !x.closest('.table-wrap table, .tabs')).filter((x) => x.getBoundingClientRect().right > innerWidth + 1).map((x) => x.innerText || x.tagName));
  check(`on a phone nothing runs off: ${v.replace(A.id, 'one')}`, !over.length, over);
}
await p.goto(base + '/?app=1#/owner?view=copies'); await until(/before erasing data/);
check('…and Put back can be seen and pressed there', await p.evaluate(() => { const b = [...document.querySelectorAll('.owner-rows button')].find((x) => /Put back/.test(x.innerText))?.getBoundingClientRect(); return !!b && b.left >= 0 && b.right <= innerWidth; }));
await press('^Owner account'); await until(/recovery codes? left/, '.modal');
check('the account window fits a phone, its buttons cover nothing', await p.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollWidth <= m.clientWidth + 1 && [...m.querySelectorAll('.form-actions')].every((x) => getComputedStyle(x).position === 'static'); }));
check('no page errors', !errors.length, errors);
await browser.close();
// as it was for the suites after this one
await owner('/account/two-step', { disable: 'off' });
check('the master key switches it off without a code', !(await owner('/account')).twoStep);
for (const s of [A.slug, 'weasel-records']) await owner(`/tenants/${s}/delete`, { confirm: s });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
