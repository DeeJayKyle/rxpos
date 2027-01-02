// A larger or smaller text size (Ctrl +, or This device → Text size) never pushes the bottom of a page or a pop-up off
// the screen (1.63.1; the owner's PC, 2 Jan 2027: the permissions could not be scrolled to Save). Every page, as the
// Windows app, at 125% and 90%: nothing that scrolls by itself is taller than the window, the side menu fills it exactly,
// and the permissions scroll to Save with whole tick boxes. Fictional data only.
//   node v122-text-size.mjs <base> <ownerKey>
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
import { asDesktopApp, APP_ARGS } from './appmode.mjs';
const [base, ownerKey, shots] = process.argv.slice(2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900) : ''}`); };
const owner = (p, body) => fetch(base + '/api/owner' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify(body) }).then((r) => r.json());
const PW = 'made-up-pass-1';
const T = (await owner('/tenants', { name: 'Text Size Pharmacy', admin: { name: 'Ada Admin', email: 'ada@size.rx', password: PW } })).tenant;
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [...APP_ARGS, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1'] });
const p = await (await b.createBrowserContext()).newPage(); await p.setViewport({ width: 1900, height: 990 });
await asDesktopApp(p, base);
const press = (re, root = 'body') => p.evaluate((s, r) => { const x = [...([...document.querySelectorAll(r)].at(-1)?.querySelectorAll('button') || [])].find((e) => e.offsetWidth && !e.disabled && new RegExp(s).test(e.textContent.trim())); x?.click(); return !!x; }, re, root);
await p.goto(base + '/' + T.slug, { waitUntil: 'networkidle2' }); await wait(400);
await p.type('input[autocomplete=username]', 'ada@size.rx'); await p.type('input[type=password]', PW); await press('^Sign in');
await p.waitForSelector('.sidebar', { timeout: 25000 }); await wait(1500);
const PAGES = '/ /pos /cashier /sales /medicines /add-stock /stock-count /expiry /inventory /purchases /customers /suppliers /chat /notes /calendar /reports /expenses /cash-book /payroll /audit /users /settings /appearance /device /help /scan /learn /weekly /shifts /transfers'.split(' ');
const size = async (z) => { await p.evaluate((v) => localStorage.setItem('rxpos-device', JSON.stringify({ ...JSON.parse(localStorage.getItem('rxpos-device') || '{}'), zoom: v })), z); await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.sidebar', { timeout: 25000 }); await wait(1200); await p.keyboard.press('Escape'); };
// scrollers taller than the window: their last lines can't be reached
const tall = () => p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.getBoundingClientRect().height > innerHeight + 1).map((e) => `${e.className} ${Math.round(e.getBoundingClientRect().height)}>${innerHeight}`));
for (const z of [1.25, 0.9]) {
  await size(z);
  const bad = [], menu = [];
  for (const to of PAGES) {
    await p.evaluate((h) => { location.hash = '#' + h; }, to); await wait(350);
    const t = await tall(); if (t.length) bad.push(to + ': ' + t.join(', '));
    const h = await p.evaluate(() => { const r = document.querySelector('.sidebar')?.getBoundingClientRect(); return r ? Math.round(r.height - innerHeight) : 0; });
    if (Math.abs(h) > 2) menu.push(`${to} ${h}`);
  }
  check(`text at ${z * 100}%: nothing on ${PAGES.length} pages scrolls below the screen`, !bad.length, bad);
  check('…and the side menu is as tall as the window', !menu.length, menu);
  await p.evaluate(() => { location.hash = '#/users'; }); await wait(500);
  await press('^Roles'); await wait(300); await press('^(Edit permissions|Permissions|New role)'); await p.waitForSelector('.perm-grid', { timeout: 8000 }); await wait(400);
  const m = await p.evaluate(() => { const d = document.querySelector('.perm-grid').closest('.modal'); d.scrollTop = 1e6; const r = d.getBoundingClientRect(), s = [...d.querySelectorAll('button')].find((x) => /^Save role/.test(x.textContent.trim())).getBoundingClientRect(), t = [...d.querySelectorAll('input[type=checkbox]')].map((x) => Math.round(x.getBoundingClientRect().width)); return { top: r.top, bottom: r.bottom, save: s.bottom, high: innerHeight, ticks: [...new Set(t)], width: Math.round(r.width) }; });
  if (shots) await p.screenshot({ path: `${shots}/perm-${z}.png` });
  check('…the permissions fit the screen and scroll to Save', m.top >= 0 && m.bottom <= m.high && m.save <= m.high, m);
  check('…with every tick box whole', m.ticks.length === 1 && m.ticks[0] >= 14, m.ticks);
  await p.keyboard.press('Escape');
}
await b.close(); await owner('/tenants/' + T.id + '/delete', { confirm: T.slug });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
