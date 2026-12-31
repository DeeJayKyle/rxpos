// The gate of Stages 2, 3, 6 and 8: sales (one paid three ways), a refund, a part return, cash in and out, and a delivery made offline in the new app, sent to a local, throw-away cloud; then both
// apps selling at the same time, connected and then both offline with the last bottle on each; and after all of it
// today's React app (built from this commit) in headless Chrome on the same fictional pharmacy must show the same stock,
// money and debts, to the shilling. It never talks to the live cloud.
//   npm ci, then:  node apps/android/tool/gate-stage2.mjs      (CHROME_PATH when Chrome is somewhere unusual)
/* global console, document, location, localStorage, window, HTMLInputElement, Event, KeyboardEvent */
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
const run = (cmd, args, opts) => { const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`); };

const site = path.join(root, 'dist');
if (!fs.existsSync(path.join(site, 'assets'))) run(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: root });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-gate-')), out = path.join(work, 'new-app.json');
const cloud = await startCloud('8792');
let browser, failed = 0;
try {
  // the new app sells in its own process; the two tell each other where they are with small files beside [out]
  const phone = spawn('flutter', ['test', 'test/cloud/stage2_gate_test.dart'], { cwd: app, stdio: 'inherit', env: { ...cloud.env, RXPOS_GATE_OUT: out } });
  const phoneEnd = new Promise((done) => phone.on('exit', done));
  const tell = (what, text = '') => { fs.writeFileSync(`${out}.${what}.part`, text); fs.renameSync(`${out}.${what}.part`, `${out}.${what}`); };
  const hear = async (what) => { for (const end = Date.now() + 240000; Date.now() < end && phone.exitCode === null; await wait(100)) if (fs.existsSync(`${out}.${what}`)) return fs.readFileSync(`${out}.${what}`, 'utf8'); throw new Error(`The new app did not get to "${what}"`); };
  const me = JSON.parse(await hear('ready'));

  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1`] });
  const p = await browser.newPage();
  await p.setViewport({ width: 1366, height: 1000 });
  const until = async (fn, what, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(300)) if (await p.evaluate(fn).catch(() => false)) return; throw new Error(`Today's app: waited in vain for ${what}\n${(await p.evaluate(() => document.body.innerText)).slice(0, 1500)}`); };
  await p.goto(`${cloud.base}/${me.slug}`, { waitUntil: 'networkidle2' });
  await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'shifts', 'settings', 'reports', 'inventory']) localStorage.setItem('rxpos-tip:' + id, '1'); });
  await p.waitForSelector('input[autocomplete=username]');
  await p.type('input[autocomplete=username]', me.email);
  await p.type('input[type=password]', me.password);
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim())).click());
  await p.waitForSelector('.sidebar', { timeout: 30000 });
  await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 'Synced');
  const page = async (hash, ready) => { await p.evaluate((h) => { location.hash = h; }, hash); await until(ready, hash); await wait(800); if (process.env.RXPOS_SHOTS) await p.screenshot({ path: path.join(process.env.RXPOS_SHOTS, `react-${hash.replace(/\W+/g, '-')}.png`) }); };
  const tables = () => p.evaluate(() => [...document.querySelectorAll('.page tr')].map((r) => [...r.querySelectorAll('th,td')].map((c) => c.innerText.replace(/\s+/g, ' ').trim())));
  const money = (t) => { const m = /(-)?\s*(?:UGX)?\s*(-)?\s*([\d,]+(?:\.\d+)?)/.exec(String(t).replace(/[−–]/g, '-')); return m ? (m[1] || m[2] ? -1 : 1) * Number(m[3].replace(/,/g, '')) : NaN; };
  const stat = (label) => p.evaluate((l) => [...document.querySelectorAll('.stat')].find((x) => x.innerText.toLowerCase().includes(l.toLowerCase()))?.querySelector('strong')?.innerText || '', label);
  const same = (what, react, flutter) => { const ok = Math.abs(react - flutter) < 0.005; if (!ok) failed++; console.log(`${ok ? 'SAME' : 'DIFFERENT'}  ${what}: today's app ${react}, new app ${flutter}`); };

  // Stage 8: both sell at the same time
  const synced = () => until(() => /Up to date/.test(document.querySelector('.pill.clock')?.title || '') && !/waiting|Syncing/i.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 'everything sent');
  const typed = (v) => p.evaluate((x) => { const i = document.querySelector('.search-row input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, x); i.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const theirs = [];
  const sell = async (name) => {
    await typed(name); await wait(400);
    await p.evaluate(() => document.querySelector('.product')?.click()); await wait(250);
    await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9', bubbles: true })));
    await until(() => /Sale complete/.test(document.querySelector('.modal')?.innerText || ''), `the sale of ${name}`);
    theirs.push(await p.evaluate(() => document.querySelector('.modal')?.innerText.match(/\bR-[A-Z0-9]+-\d{2,}-\d{6,}\b|\bR[0-9A-Z]{7}\b/)?.[0] || ''));
    await p.keyboard.press('Escape'); await wait(200);
  };
  await page('#/pos', () => document.querySelectorAll('.product').length > 0);
  tell('selling');
  for (const name of ['Amoxa', 'Brufa', 'Amoxa', 'Dolo', 'Amoxa', 'Brufa']) await sell(name);
  await hear('sold');
  await synced(); await wait(7000); // the new app's last sale has arrived too
  await p.setOfflineMode(true); await wait(300);
  await sell('Cefo'); // the last bottle, sold on the phone as well
  await sell('Amoxa');
  tell('offline');
  await hear('offline-too');
  await p.setOfflineMode(false);
  await synced();
  if (theirs.some((x) => !x)) throw new Error(`A receipt has no number: ${theirs}`);
  tell('back', JSON.stringify(theirs));
  if (await phoneEnd !== 0) throw new Error('The new app\'s half failed');
  const mine = JSON.parse(fs.readFileSync(out, 'utf8'));
  await wait(7000); await synced();

  await page('#/reports?tab=balance', () => document.querySelectorAll('.page button').length > 3);
  for (const name of ['Money', 'Balance sheet']) { await p.evaluate((n) => [...document.querySelectorAll('.page button, .page [role=tab]')].find((x) => x.textContent.trim().toLowerCase() === n.toLowerCase())?.click(), name); await wait(500); }
  await until(() => !!document.querySelector('.statement'), 'the balance sheet');
  const sheet = await tables(), row = (re) => money((sheet.find((r) => re.test(r[0])) || [])[1]);
  if (process.env.GATE_DEBUG) console.log(sheet);
  same('stock at cost', row(/^Stock/i), mine.stockValue);
  same('the client owes', row(/^Sample Client$/), mine.client);
  same('owed to the supplier', row(/^Sample Wholesalers$/), mine.supplier);
  same('cash drawer', row(/^Cash at hand/i), mine.accounts['cash-drawer']);

  await page('#/shifts', () => /Cash expected in drawer/i.test(document.body.innerText));
  same('sales of the shift', money(await stat('Sales this shift')), mine.shiftSales);
  same('cash expected in the drawer', money(await stat('Cash expected in drawer')), mine.expectedCash);

  // Stage 3: each way of paying, from the sales report (a split sale counts under each of its methods)
  await page('#/reports?tab=sales', () => /By payment method/i.test(document.querySelector('.page')?.innerText || ''));
  const report = await p.evaluate(() => document.querySelector('.page').innerText.replace(/\s+/g, ' '));
  for (const [name, amount] of Object.entries(mine.byMethod)) {
    const shown = report.includes(`${name} `) && report.includes(Number(amount).toLocaleString('en-US'));
    if (!shown) failed++;
    console.log(`${shown ? 'SAME' : 'DIFFERENT'}  paid by ${name}: new app ${amount}`);
  }

  // Stage 6: the income statement, the cash flow and the weekly summary (figures in brackets are taken off)
  for (const [tab, title] of [['income', 'Income statement'], ['cashflow', 'Cash flow statement']]) {
    for (const name of ['Money', tab === 'income' ? 'Income statement' : 'Cash flow']) {
      await p.evaluate((n) => [...document.querySelectorAll('.page button, .page [role=tab]')].find((x) => x.textContent.trim().toLowerCase() === n.toLowerCase())?.click(), name);
      await wait(500);
    }
    await until(new Function(`return (document.querySelector('.statement h3')?.innerText || '').toLowerCase().startsWith('${title.toLowerCase()}')`), title);
    const lines = await tables();
    for (const [name, amount] of Object.entries(mine[tab])) {
      const shown = (lines.find((r) => r[0] === name) || [])[1] || '';
      same(`${title}: ${name}`, money(shown) * (/^\(/.test(shown) ? -1 : 1), Math.round(amount));
    }
  }
  await page('#/weekly', () => /Weekly summary/i.test(document.querySelector('.page h1')?.innerText || ''));
  await p.evaluate(() => [...document.querySelectorAll('.page button')].find((x) => x.textContent.trim() === 'Later').click());
  await wait(500);
  for (const [name, amount] of Object.entries(mine.week)) same(`weekly summary: ${name}`, money(await stat(name)), Math.round(amount));

  await page('#/inventory', () => /Dolo Gel/.test(document.querySelector('.page')?.innerText || ''));
  await p.evaluate(() => [...document.querySelectorAll('.page button')].find((x) => /^All\W*\d*$/.test(x.textContent.trim()))?.click()); await wait(800); // the one below zero too
  const heads = await p.evaluate(() => [...document.querySelectorAll('.page th')].map((x) => x.innerText.trim())), list = await tables();
  const col = (re) => heads.findIndex((h) => re.test(h));
  if (process.env.GATE_DEBUG) console.log(heads, list);
  for (const [name, qty] of Object.entries(mine.stock)) {
    const r = list.find((x) => x.some((c) => c.startsWith(name))) || [];
    same(`${name}, in stock`, money(r[col(/stock|qty/i)]), qty);
    same(`${name}, price`, money(r[col(/^(retail|price)/i)]), mine.prices[name]);
  }

  await page('#/sales', (() => /Sample Client/.test(document.querySelector('.page')?.innerText || '')));
  const text = await p.evaluate(() => document.querySelector('.page').innerText);
  for (const n of mine.numbers) { const times = text.split(n).length - 1; if (times < 1) failed++; console.log(`${times ? 'SAME' : 'DIFFERENT'}  receipt ${n} is listed`); }
} catch (e) {
  failed++; console.error(String(e.stack || e));
} finally {
  await browser?.close();
  cloud.stop();
}
console.log(failed ? `\n${failed} differences` : '\nThe two apps agree to the shilling');
process.exit(failed ? 1 : 0);
