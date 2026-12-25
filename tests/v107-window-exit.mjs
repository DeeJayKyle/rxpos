// The Windows app's top bar and "Exit – are you sure?" (src/components/WindowButtons.tsx, ExitScreen.tsx), in Chrome with
// a stand-in for the app's bridge (tests/electron-update.mjs drives the real one). The Windows app talks to rxposug.com:
// here every such call is answered by the local test cloud, and no other address can be reached.
//   node v107-window-exit.mjs <base> <ownerKey>          Fictional data only.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CHROME } from './chrome.mjs';
const [base, ownerKey] = process.argv.slice(2);
const SHOTS = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + String(x).slice(0, 500) : ''}`); };
const t = await fetch(base + '/api/owner/tenants', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerKey }, body: JSON.stringify({ name: 'Exit Pharmacy', admin: { name: 'Ada Admin', email: 'ada@exit.rx', password: 'ada-pass-1234' } }) }).then((r) => r.json());
if (!t.tenant) { console.log('FAIL  make the test pharmacy  ' + JSON.stringify(t)); process.exit(1); }
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1', '--no-proxy-server'] });
const p = await b.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
const shot = async (n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const until = async (fn, ms = 15000, ...a) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, ...a).catch(() => false)) return true; await wait(100); } return false; };
await p.setBypassCSP(true); // the website's own rules; the Windows app has its own (electron/main.cts), which allow api.rxposug.com
await p.setUserAgent((await b.userAgent()) + ' Electron/43');
await p.evaluateOnNewDocument(() => {
  const nop = () => {}, full = []; let on = true; window.__exits = 0; window.__tray = 0;
  window.rxposShell = { ownFrame: true, ready: nop, check: async () => ({ status: 'current' }), updateInfo: async () => ({}), setTray: nop, setBadge: nop, attention: nop, show: nop, status: nop,
    onZoomStep: nop, onZoomAdopt: nop, onUpdateReady: nop, minimize: nop, fullscreen: async () => on, onFullscreen: (f) => full.push(f), toggleFull: () => { on = !on; full.forEach((f) => f(on)); },
    onAskExit: (f) => { window.__ask = f; }, exitAsked: nop, exit: () => { window.__exits++; }, hideToTray: () => { window.__tray++; } };
});
let hold = 0, down = false; // the cloud, slow or not answering
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
await p.setRequestInterception(true);
p.on('request', async (r) => {
  try {
    const u = new URL(r.url());
    if (!/(^|\.)rxposug\.com$/.test(u.hostname)) return await r.continue();
    if (r.method() === 'OPTIONS') return await r.respond({ status: 204, headers: CORS });
    if (down) return await r.abort('connectionrefused');
    if (/sync/.test(u.pathname)) { if (hold) await wait(hold); }
    const { host: _h, ...headers } = r.headers();
    const body = r.method() === 'GET' ? undefined : (await r.fetchPostData()) ?? r.postData();
    const a = await fetch(base + u.pathname + u.search, { method: r.method(), headers, body });
    await r.respond({ status: a.status, headers: { ...CORS, 'Content-Type': a.headers.get('content-type') || 'application/json' }, body: Buffer.from(await a.arrayBuffer()) });
  } catch { r.abort().catch(() => {}); }
});
const lines = []; const cdp = await p.createCDPSession(); await cdp.send('Network.enable'); cdp.on('Network.webSocketCreated', (e) => lines.push(e.url)); // the live connection's addresses
await p.setViewport({ width: 1366, height: 768 });
await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
await p.waitForSelector('input[autocomplete=username]', { timeout: 20000 });
check('the sign-in page has the window buttons in its corner', await until(() => { const w = document.querySelector('.window-buttons.corner')?.getBoundingClientRect(); return w && w.top === 0 && w.right === innerWidth; }));
await p.type('input[autocomplete=username]', 'ada@exit.rx'); await p.type('input[type=password]', 'ada-pass-1234');
await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
await p.waitForSelector('.sidebar', { timeout: 20000 });
check('signed in and synced with the test cloud', await until(() => /Synced/.test(document.querySelector('.pill.clock .clock-state')?.innerText || ''), 30000), await p.evaluate(() => document.querySelector('.topbar')?.innerText));

const live = lines.filter((u) => u.includes('/api/live'));
check('the live connection opens with a short-lived ticket, never the sign-in pass in its address', live.length > 0 && live.every((u) => /[?&]ticket=/.test(u) && !/token=/.test(u)), live.map((u) => u.replace(/=[^&]{12,}/g, '=…')).join(' ') || 'no live connection');

// ---- the top bar ----
const bad = [];
// the longest state the clock shows (offline, records waiting), as a till has when its line drops
await p.evaluate(() => { const s = document.querySelector('.pill.clock .clock-state'); if (s) s.textContent = 'Offline · 1,284 waiting'; });
for (const w of [1920, 1440, 1366, 1320, 1280, 1241, 1240, 1180, 1100, 1099, 1024, 960, 900, 820, 700, 640]) {
  await p.setViewport({ width: w, height: 768 }); await wait(250);
  const r = await p.evaluate(() => { const x = document.querySelector('.topbar > .window-buttons')?.getBoundingClientRect(); return { right: x?.right, top: x?.top, wide: document.documentElement.scrollWidth, n: document.querySelectorAll('.topbar > .window-buttons button').length }; });
  if (r.right !== w || r.top !== 0 || r.wide > w || r.n !== 3) bad.push(w + JSON.stringify(r));
}
check('Minimise, Restore and Close sit in the corner of the top bar at every width', !bad.length, bad.join(' '));
await p.setViewport({ width: 1366, height: 768 });
await p.click('.window-buttons [aria-label=Restore]');
check('Restore turns into Full screen', await until(() => !!document.querySelector('.window-buttons [aria-label="Full screen"]')));

// ---- the exit screen ----
const asked = () => until(() => !!document.querySelector('.exit-screen'), 5000);
const words = () => p.evaluate(() => document.querySelector('.exit-screen')?.innerText || '');
await p.click('.window-buttons .close'); await asked(); await shot('exit-1-ask');
check('Close asks first', /Exit – are you sure\?/.test(await words()), await words());
await p.keyboard.press('Enter');
check('Enter (a scanner) means No, and nothing closed', await until(() => !document.querySelector('.exit-screen'), 3000) && await p.evaluate(() => window.__exits) === 0);
await p.evaluate(() => window.__ask()); await asked(); await p.keyboard.press('Escape');
check('Alt+F4 asks too, and Escape means No', await until(() => !document.querySelector('.exit-screen'), 3000));
await p.evaluate(() => window.__ask()); await asked(); await p.click('.exit-tray');
check('it can keep running in the background instead', await p.evaluate(() => window.__tray === 1 && window.__exits === 0));

// records waiting: the cloud is slow, then answers
const change = async (name) => { // a new customer, through the app's own form
  await p.evaluate(() => { location.hash = '#/customers'; }); await wait(900);
  await p.evaluate(() => [...document.querySelectorAll('.content button')].find((x) => /(Add|New) customer/i.test(x.textContent))?.click());
  await p.waitForSelector('.modal input', { timeout: 8000 });
  const box = await p.evaluateHandle(() => [...document.querySelectorAll('.modal label')].find((l) => /name/i.test(l.innerText))?.querySelector('input') || document.querySelector('.modal input'));
  await box.asElement().type(name);
  await p.evaluate(() => [...document.querySelectorAll('.modal button')].filter((x) => /^(Save|Add|Create)/i.test(x.textContent.trim())).pop()?.click());
  return until(() => !document.querySelector('.modal'), 8000);
};
const inCloud = async (name) => { const r = await fetch(`${base}/api/owner/tenants/${t.tenant.id}/records?t=customers`, { headers: { Authorization: 'Bearer ' + ownerKey } }); return (await r.text()).includes(name); };
hold = 2500;
check('a new customer is saved', await change('Zara Exit'));
await p.evaluate(() => window.__ask()); await asked(); await p.click('.exit-yes');
check('Yes shows "Backing up" with its bar', await until(() => /Backing up, please wait/.test(document.querySelector('.exit-screen')?.innerText) && !!document.querySelector('.exit-bar i'), 5000), await words());
await shot('exit-2-backup');
check('…and does not close before it is done', await p.evaluate(() => window.__exits) === 0);
check('…then closes when the cloud has everything', await until(() => /Everything is backed up/.test(document.querySelector('.exit-screen')?.innerText), 18000) && await until(() => window.__exits === 1, 3000), await words());
hold = 0;
const got = await inCloud('Zara Exit'); check('the customer is in the cloud', got, String(got));

// the cloud can't be reached: No still works during the wait, and Yes never traps anyone
await p.evaluate(() => document.querySelector('.exit-no')?.click()); await wait(300);
down = true; check('another customer, with the cloud away', await change('Yusuf Later'));
await p.evaluate(() => window.__ask()); await asked(); await p.click('.exit-yes'); await wait(1200); await p.click('.exit-no');
check('No stops an exit that is backing up', await until(() => !document.querySelector('.exit-screen'), 3000));
await wait(1500); check('…for good', await p.evaluate(() => window.__exits) === 1);
await p.setOfflineMode(true);
await p.evaluate(() => window.__ask()); await asked(); await p.click('.exit-yes');
check('offline it says what is saved on this PC', await until(() => /\d+ records? saved on this PC/.test(document.querySelector('.exit-screen')?.innerText), 6000), await words());
check('…without a full bar, as nothing was sent', await p.evaluate(() => !document.querySelector('.exit-bar')));
await shot('exit-3-offline');
check('…and closes', await until(() => window.__exits === 2, 8000));
check('no page errors', !errors.length, errors.join(' | '));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
