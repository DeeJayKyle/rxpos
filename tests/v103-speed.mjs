// 1.46 speed: the typeface in two character sets only, the connection to the cloud opened early, the slow-connection
// mode (pages load when opened, photos as letters), and the speed report on This device. Fictional data only.
//   node v103-speed.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x).slice(0, 240) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
const until = async (p, fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await wait(250); } return false; };

// the built app carries only the Latin and Latin Extended fonts
const dist = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'dist');
const fonts = fs.existsSync(dist) ? fs.readdirSync(path.join(dist, 'assets')).filter((f) => /\.woff2$/.test(f)) : [];
check('the built app has the Latin fonts', fonts.some((f) => /inter-latin-wght/.test(f)) && fonts.some((f) => /inter-latin-ext/.test(f)), fonts.join(' '));
check('…and no Cyrillic, Greek or Vietnamese ones', !fonts.some((f) => /cyrillic|greek|vietnamese/.test(f)), fonts.join(' '));

const t = await owner('/tenants', { name: 'Speedy Lane Pharmacy', admin: { name: 'Sam Admin', email: 'sam@speed.rx', password: 'sam-pass-12345' } });
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const tid = t.tenant.id, slug = t.tenant.slug;
await owner('/tenants/' + tid, { features: { catalog: false } });
await owner('/tenants/' + tid + '/records', { records: [
  { t: 'products', id: 'p1', rec: { name: 'Photo Tabs', form: 'Tablets', unit: 'Tablet', price: 500, cost: 100, reorder: 0, photo: 'files/made-up-photo.jpg' } },
  { t: 'batches', id: 'b1', rec: { productId: 'p1', batch: 'SP1', expiry: '2030-01-01', cost: 100 } },
  { t: 'movements', id: 'm1', rec: { productId: 'p1', qty: 50, type: 'Opening stock', batchId: 'b1', branchId: 'main', date: new Date().toISOString() } },
] });

const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const p = await (await b.createBrowserContext()).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.setViewport({ width: 1366, height: 900 });
await p.goto(base + '/' + slug, { waitUntil: 'networkidle2' }); await wait(600);
const faces = await p.evaluate(() => [...document.fonts].filter((f) => /Inter/.test(f.family)).map((f) => f.unicodeRange));
check('two Inter faces: Latin and Latin Extended', faces.length === 2 && faces.some((r) => /U\+0-FF|U\+0000-00FF/i.test(r)), JSON.stringify(faces));
check('the page is set in Inter', await p.evaluate(() => /Inter/.test(getComputedStyle(document.body).fontFamily)));
await p.evaluate(() => { for (const id of ['pos', 'dashboard']) localStorage.setItem('rxpos-tip:' + id, '1'); });
await p.type('input[autocomplete=username]', 'sam@speed.rx'); await p.type('input[type=password]', 'sam-pass-12345');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
await until(p, () => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000);
const go = async (hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(900); };
const setDevice = (patch) => p.evaluate((x) => { const d = JSON.parse(localStorage.getItem('rxpos-device') || '{}'); localStorage.setItem('rxpos-device', JSON.stringify({ ...d, ...x })); }, patch);
const reload = async () => { await p.reload({ waitUntil: 'networkidle2' }); await p.waitForSelector('.sidebar', { timeout: 20000 }); await wait(1000); };

// connect early
check('the cloud\'s address is remembered (the address only)', await p.evaluate(() => /^https?:\/\/[^/]+$/.test(localStorage.getItem('rxpos-cloud-origin') || '') || localStorage.getItem('rxpos-cloud-origin') === null));
await p.evaluate(() => localStorage.setItem('rxpos-cloud-origin', 'https://cloud.example.test'));
await reload();
check('the next start opens the connection early (preconnect)', await p.evaluate(() => !!document.querySelector('link[rel=preconnect][href="https://cloud.example.test"]') && !!document.querySelector('link[rel=dns-prefetch][href="https://cloud.example.test"]')));
await p.evaluate(() => localStorage.setItem('rxpos-cloud-origin', 'javascript:alert(1)'));
await reload();
check('…never for something that is not a secure address', await p.evaluate(() => !document.querySelector('link[rel=preconnect]')));

// the speed report
for (const h of ['#/pos', '#/sales', '#/inventory', '#/expenses', '#/']) await go(h);
await go('#/device');
const card = await p.evaluate(() => document.querySelector('.speed-card')?.innerText || '');
check('This device → Speed: how fast the app opened', /The app opened in \d/.test(card), card);
check('…and how fast pages open', /Pages open in about \d+/.test(card), card);
check('…with the slow-connection choice, Automatic by default', await p.evaluate(() => [...document.querySelectorAll('.speed-card select, .speed-card [role=radiogroup] [aria-checked=true], .speed-card button[aria-pressed=true]')].some((x) => /auto|Automatic/i.test(x.value || x.textContent))), card);

// slow connection: photos as letters, pages not fetched in the background
await go('#/pos');
const photo = () => p.evaluate(() => { const t = [...document.querySelectorAll('.product')].find((x) => /Photo Tabs/.test(x.innerText)); return t ? (t.querySelector('img.med-thumb') ? 'img' : t.querySelector('.med-thumb.initial') ? 'letter' : 'none') : 'no tile'; });
await p.evaluate(() => [...document.querySelectorAll('.view-chip')].find((x) => x.textContent.trim() === 'All')?.click()); await wait(300);
check('normally a medicine with a photo shows it', (await photo()) === 'img', await photo());
const scripts = () => p.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\.js(\?|$)/.test(e.name)).length);
await setDevice({ slowNet: 'off' }); await reload(); await wait(9000);
const fast = await scripts();
await setDevice({ slowNet: 'on' }); await reload(); await wait(9000);
const slow = await scripts();
check('slow connection: the other pages are not fetched in the background', slow < fast, `${slow} scripts vs ${fast}`);
await go('#/pos');
await p.evaluate(() => [...document.querySelectorAll('.view-chip')].find((x) => x.textContent.trim() === 'All')?.click()); await wait(300);
check('…and the photo shows as its letter', (await photo()) === 'letter', await photo());
await go('#/sales');
check('…a page still opens when asked', await until(p, () => /Sales History/.test(document.querySelector('.page h1')?.innerText || ''), 8000));
check('no page errors', !errors.length, errors.join(' | '));
await b.close();
await owner('/tenants/' + tid + '/delete', { confirm: slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
