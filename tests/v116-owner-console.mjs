// The Owner Console: finding a pharmacy, the browser's Back, leaving without saving, erasing data only when it is meant,
// names on its buttons, its phone layout, and what it writes in the pharmacy's audit log. Made-up pharmacies.
//   node v116-owner-console.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 300) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const A = (await owner('/tenants', { name: 'Aardvark Console Pharmacy', slug: 'aardvark-console', branches: [{ name: 'Spare' }], admin: { name: 'Ada Only', email: 'ada@aardvark.rx', password: 'made-up-pass-1' } })).tenant;
await owner('/tenants', { name: 'Zebra Console Pharmacy', slug: 'zebra-console', notes: 'ring Zoe', admin: { name: 'Zoe', email: 'zoe@zebra.rx', password: 'made-up-pass-1' } });
await owner(`/tenants/${A.id}/records`, { records: [{ t: 'products', id: 'p1', rec: { name: 'Pretendol', price: 1000 } }, { t: 'customers', id: 'c1', rec: { name: 'Pat Client' } }, { t: 'roles', id: 'night', rec: { name: 'Night seller', permissions: ['pos.sell'] } }] });
await owner(`/tenants/${A.id}/users`, { user: { name: 'Nora Night', email: 'nora@aardvark.rx', role: 'night', password: 'made-up-pass-1' } });
const medicines = async () => (await owner(`/tenants/${A.id}/records?t=products`)).total, clients = async () => (await owner(`/tenants/${A.id}/records?t=customers&q=Pat`)).total;
const log = async () => (await owner(`/tenants/${A.id}/records?t=audit`)).rows.map((r) => r.rec.action + ' ' + r.rec.details).join('\n');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const p = await browser.newPage();
await p.setViewport({ width: 1280, height: 850 });
const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (/Pattern attribute/.test(m.text())) errors.push(m.text()); });
await p.evaluateOnNewDocument((k) => sessionStorage.setItem('rxpos-owner-key', k), ownerKey);
const text = (sel = 'body') => p.evaluate((s) => [...document.querySelectorAll(s)].at(-1)?.innerText || '', sel);
const until = async (re, sel) => { for (let i = 0; i < 40; i++) { if (re.test(await text(sel))) return true; await wait(200); } return false; };
const press = async (re, root = 'body') => { const ok = await p.evaluate((re, root) => { const b = [...([...document.querySelectorAll(root)].at(-1)?.querySelectorAll('button') || [])].find((x) => x.offsetWidth && new RegExp(re).test((x.getAttribute('aria-label') || x.innerText || x.title).trim())); b?.click(); return !!b; }, re, root); await wait(600); return ok; };
const cards = () => p.evaluate(() => [...document.querySelectorAll('.tenant-card h3')].map((x) => x.innerText));
await p.goto(base + '/?app=1#/owner', { waitUntil: 'domcontentloaded' });
check('the console opens on its pharmacies', await until(/Aardvark Console/));

// ---- finding
await p.type('.owner-find input', 'ring zoe'); await wait(300);
check('a search finds a pharmacy by its note', (await cards()).join() === 'Zebra Console Pharmacy', (await cards()).join());
await p.focus('.owner-find input'); for (let i = 0; i < 8; i++) await p.keyboard.press('Backspace'); await wait(300);
check('the lists say how many are in them', /All \(\d+\)/.test(await text('.owner-find')));

// ---- one pharmacy, in the address
await p.evaluate(() => [...document.querySelectorAll('.tenant-card')].find((x) => /Aardvark/.test(x.innerText)).click());
check('a pharmacy opens with its own address', (await until(/Shared pharmacy defaults/)) && /p=/.test(p.url()), p.url());
check('Delete is only under Reset / delete, not beside Open', !(await p.evaluate(() => [...document.querySelectorAll('.owner-actions button')].some((x) => /Delete/.test(x.innerText)))));
await press('^Staff');
check('a reload stays on the pharmacy and its tab', await p.reload({ waitUntil: 'domcontentloaded' }).then(() => until(/Nora Night/)));
check('roles are shown by name, the pharmacy\'s own too', /Night seller/.test(await text('table')) && /Administrator/.test(await text('table')), await text('table'));
check('every button has a name', await p.evaluate(() => [...document.querySelectorAll('button')].every((b) => !b.offsetWidth || b.innerText.trim() || b.title || b.getAttribute('aria-label'))));
await p.evaluate(() => [...document.querySelectorAll('tr')].find((x) => /Ada Only/.test(x.innerText)).querySelectorAll('button')[2].click()); await wait(400);
check('disabling asks first, and says who is the only administrator', /only administrator/.test(await text('.modal')), await text('.modal'));
await press('^Cancel', '.modal');
await p.evaluate(() => [...document.querySelectorAll('tr')].find((x) => /Nora Night/.test(x.innerText)).querySelector('button.danger').click()); await wait(400);
await press('^Delete', '.modal');
check('a deleted person is gone, and it is in the audit log', (await until(/^(?![\s\S]*Nora Night)/, 'table')) && /User deleted by owner Nora Night/.test(await log()), await log());

// ---- leaving without saving
await press('^Features');
await p.evaluate(() => document.querySelector('.page input[type=checkbox]').click()); await wait(200);
await press('^Branches');
check('leaving a tab with unsaved features asks', /Leave without saving the features/.test(await text('.modal')), await text('.modal'));
await press('^Cancel', '.modal');
check('…Cancel stays, with what was changed', /Save features/.test(await text('.page')));
await press('^Branches'); await press('^Leave', '.modal'); await until(/Spare/);
await press('^Features'); await wait(300); await press('^Branches');
check('…Leave goes, and nothing unsaved is left behind', /Spare/.test(await text('.page')) && !(await p.$('.modal')));

// ---- erasing
await press('^Reset / delete'); await press('^Reset data');
check('Reset data: one question, medicines kept unless ticked', (await p.evaluate(() => document.querySelector('.modal input[type=checkbox]')?.checked)) === false);
check('…it can\'t be pressed before the address is typed', await p.evaluate(() => document.querySelector('.modal .danger-solid').disabled));
await press('^Cancel', '.modal'); await wait(300);
check('…Cancel erases nothing and asks nothing more', !(await p.$('.modal')) && (await medicines()) === 1 && (await clients()) === 1);
await press('^Reset data'); await p.type('.modal input:not([type=checkbox])', 'aardvark-console'); await press('^Erase data', '.modal'); await until(/records erased/);
check('…erased: the clients go, the medicines stay', (await clients()) === 0 && (await medicines()) === 1, `${await clients()} ${await medicines()}`);

// ---- Back, and a phone
await p.goBack(); await wait(900);
check('the browser\'s Back returns to the list', /Client pharmacies/.test(await text('h1')), p.url());
await p.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true }); await wait(500);
const wide = () => p.evaluate(() => [...document.querySelectorAll('.page button, .page a, .topbar button')].filter((b) => b.offsetWidth && !b.closest('.table-wrap') && (b.getBoundingClientRect().right > innerWidth + 1 || b.scrollWidth > b.clientWidth + 2)).map((b) => b.innerText || b.title).join());
check('a phone: nothing runs off the list', (await wide()) === '', await wide());
await p.evaluate(() => [...document.querySelectorAll('.tenant-card')].find((x) => /Aardvark/.test(x.innerText)).click()); await until(/Shared pharmacy defaults/);
check('…Suspend and Open have their names', await p.evaluate(() => [...document.querySelectorAll('.owner-actions .btn')].every((b) => b.innerText.trim() && parseFloat(getComputedStyle(b).fontSize) >= 12 && b.clientWidth > 70)));
await press('^Staff'); await wait(300);
check('…nor off a pharmacy\'s staff', (await wide()) === '', await wide());
await press('^Overview'); await p.goBack(); await wait(600);
await press('^New pharmacy'); await p.type('.modal input', 'New & Made-up'); await press('^Create pharmacy', '.modal');
check('a web address is checked as it is typed (its pattern works)', !errors.length, errors.join(' | '));
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
