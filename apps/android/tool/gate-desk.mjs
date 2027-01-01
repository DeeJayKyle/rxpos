// One cashier desk, two apps: today's React app (built from this commit, headless Chrome) and the new app
// (test/cloud/desk_today_test.dart) on one fictional pharmacy of a local, throw-away cloud. Never the live cloud.
//   npm ci, then:  node apps/android/tool/gate-desk.mjs
/* global console, document, location, localStorage, window, KeyboardEvent, fetch */
import process from 'node:process';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { startCloud, root, app } from './local-cloud.mjs';

if (!process.env.CHROME_PATH && fs.existsSync('/opt/pw-browsers/chromium')) process.env.CHROME_PATH = '/opt/pw-browsers/chromium';
const { CHROME } = await import(path.join(root, 'tests/chrome.mjs'));
const { default: puppeteer } = await import('puppeteer-core');
if (!fs.existsSync(path.join(root, 'dist/assets'))) spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-desk-')), 'desk');
const cloud = await startCloud('8793');
const own = async (where, body) => {
  const r = await fetch(`${cloud.base}/api/owner${where}`, { method: 'POST', headers: { Authorization: `Bearer ${cloud.env.RXPOS_OWNER_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${where}: ${j.error}`);
  return j;
};
let browser, page, failed = 0;
const shot = async (name) => { if (process.env.RXPOS_SHOTS && page) await page.screenshot({ path: path.join(process.env.RXPOS_SHOTS, `${name}.png`) }); };
try {
  const { tenant } = await own('/tenants', { name: 'One Desk Pharmacy', admin: { name: 'Dora Admin', email: 'dora@test.rx', password: 'made-up-pass-1' } });
  await own(`/tenants/${tenant.id}`, { features: { catalog: false, weather: false, promos: false, cashierDesk: true } });
  for (const [name, role] of [['Amina', 'dispenser'], ['Ben', 'cashier']]) await own(`/tenants/${tenant.id}/users`, { user: { name, email: `${name.toLowerCase()}@test.rx`, password: 'made-up-pass-1', role } });
  await own(`/tenants/${tenant.id}/records`, { records: [
    { t: 'settings', id: 'settings', rec: { cashierDesk: { branches: { main: '2026-11-01T08:00:00.000Z' } } } },
    { t: 'products', id: 'h1', rec: { name: 'Amoxa 500mg Caps', unit: 'Capsule', price: 500, cost: 300.5, reorder: 0 } },
    { t: 'batches', id: 'hb', rec: { productId: 'h1', batch: 'H1', expiry: '2031-01-31', cost: 300.5, received: '2026-11-01' } },
    { t: 'movements', id: 'hm', rec: { productId: 'h1', batchId: 'hb', qty: 20, type: 'Opening stock', date: '2026-11-01T08:00:00.000Z', branchId: 'main', user: 'Dora Admin' } },
  ] });

  const phone = spawn('flutter', ['test', '--no-pub', 'test/cloud/desk_today_test.dart'], { cwd: app, stdio: 'inherit', env: { ...cloud.env, RXPOS_GATE_OUT: out } });
  const phoneEnd = new Promise((done) => phone.on('exit', done));
  const tell = (what, text = '') => { fs.writeFileSync(`${out}.${what}.part`, text); fs.renameSync(`${out}.${what}.part`, `${out}.${what}`); };
  const hear = async (what) => { for (const end = Date.now() + 120000; Date.now() < end && phone.exitCode === null; await wait(100)) if (fs.existsSync(`${out}.${what}`)) { await wait(50); return fs.readFileSync(`${out}.${what}`, 'utf8'); } if (fs.existsSync(`${out}.${what}`)) return fs.readFileSync(`${out}.${what}`, 'utf8'); throw new Error(`The new app never said "${what}"`); };

  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
  const until = async (fn, what, ...args) => { for (const end = Date.now() + 30000; Date.now() < end; await wait(200)) if (await page.evaluate(fn, ...args).catch(() => false)) return; throw new Error(`Today's app: waited in vain for ${what}\n${await page.evaluate(() => document.body.innerText.slice(0, 1500))}`); };
  const press = async (text) => { await until((t) => [...document.querySelectorAll('button')].some((x) => !x.disabled && x.textContent.trim() === t), `the button ${text}`, text); await page.evaluate((t) => [...document.querySelectorAll('button')].filter((x) => !x.disabled && x.textContent.trim() === t).at(-1).click(), text); await wait(300); };
  const open = async (email) => {
    page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 1366, height: 1000 });
    await page.goto(`${cloud.base}/${tenant.slug}`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => { for (const id of ['pos', 'dashboard', 'shifts', 'cashier']) localStorage.setItem('rxpos-tip:' + id, '1'); });
    await page.waitForSelector('input[autocomplete=username]');
    await page.type('input[autocomplete=username]', email);
    await page.type('input[type=password]', 'made-up-pass-1');
    await page.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim())).click());
    await page.waitForSelector('.sidebar', { timeout: 30000 });
    await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 'Synced');
  };
  const f9 = () => page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true })));
  const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
  await hear('ready');

  await open('amina@test.rx');
  await go('#/pos');
  await until(() => document.querySelectorAll('.product').length > 0, 'the medicines');
  await page.evaluate(() => document.querySelector('.product').click()); await wait(300);
  await page.evaluate(() => document.querySelector('.product').click()); await wait(300);
  await f9();
  await until(() => /\b[A-HJ-NP-Z]1\b/.test(document.querySelector('.modal')?.innerText || ''), 'the token');
  await shot('today-token');
  tell('sent', await page.evaluate(() => document.querySelector('.modal').innerText.match(/\b[A-HJ-NP-Z]1\b/)[0]));
  const number = await hear('paid');
  await page.keyboard.press('Escape'); await go('#/cashier');
  await until((n) => document.querySelector('.desk-page')?.innerText.includes(n), `the payment ${number}`, number);
  await shot('today-paid-by-new');
  await press('Hand over'); await wait(300); await press('Medicine handed over');
  await until(() => !/PAID/.test(document.querySelector('.desk-page').innerText), 'handed over');
  tell('handed');

  const token = await hear('sent-here');
  await open('ben@test.rx');
  await go('#/cashier');
  await until((n) => !!document.querySelector(`.desk-row[data-token="${n}"]`), `the token ${token}`, token);
  await press('Take payment');
  await until(() => /Charge UGX/.test(document.body.innerText), 'the till');
  await wait(600); await shot('today-paying-new');
  await f9(); await wait(600);
  if (await page.evaluate(() => /Start your shift/.test(document.body.innerText))) { await press('Start shift and charge'); }
  await until(() => /Sale complete/.test(document.querySelector('.modal')?.innerText || ''), 'the sale');
  tell('paid-there');
  const stock = Number(await hear('done'));
  if (await phoneEnd !== 0) throw new Error("The new app's half failed");
  await page.keyboard.press('Escape'); await go('#/cashier');
  await until(() => !/PAID/.test(document.querySelector('.desk-page')?.innerText || 'PAID'), 'handed over in the new app');
  if (stock !== 15) throw new Error(`Stock is ${stock}, not 15`);
} catch (e) {
  failed++; console.error(String(e.stack || e)); await shot('failed').catch(() => {});
} finally {
  await browser?.close();
  cloud.stop();
}
console.log(failed ? '\nThe two apps do not share one desk' : '\nThe two apps share one cashier desk');
process.exit(failed ? 1 : 0);
