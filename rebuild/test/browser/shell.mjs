// Browser checks of the shell (Chromium via Playwright, pre-installed): menu by role, F-keys, phone layout,
// training banner, accessibility (axe) on a light and a dark theme, and no console errors. Screenshots to an out dir.
//   npx vite build && node test/browser/shell.mjs <outdir>
import { createRequire } from 'node:module';
// Playwright is pre-installed globally in CI images and this environment; it is not a dependency of the app
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const dist = new URL('../../dist/', import.meta.url).pathname;
const out = process.argv[2] || '/tmp/rxnext-shots';
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
  res.end(readFileSync(p));
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
const axe = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok' : 'NOT OK'} - ${what}`); if (!ok) failed++; };

const browser = await chromium.launch();
const errors = [];
async function page(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, bypassCSP: true }) // only so the test can inject axe;
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url);
  return p;
}
const menu = (p) => p.$$eval('.side nav a', (as) => as.map((a) => a.textContent.trim()));
const axeRun = async (p) => { await p.addScriptTag({ content: axe }); return p.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id} (${v.nodes.length})`)); };

// desktop, cashier
const d = await page({ width: 1366, height: 860 });
let m = await menu(d);
check(m.some((x) => x.startsWith('POS – Retail')) && !m.some((x) => x.startsWith('Expenses')) && !m.some((x) => x.startsWith('Settings')), 'cashier menu: POS yes, Expenses and Settings no');
await d.screenshot({ path: `${out}/desktop-cashier.png` });
await d.keyboard.press('F2');
check((await d.textContent('main h1')) === 'POS – Retail', 'F2 opens the retail POS');
check((await d.textContent('main')).includes('Not built yet'), 'an unbuilt page says so');
await d.goto(url + '#/expenses');
check((await d.textContent('main')).includes('does not include this page'), 'a page outside the role is refused, not shown');
await d.goto(url + '#/');
await d.selectOption('.preview-bar select >> nth=0', 'admin');
m = await menu(d);
check(m.length === 54, `administrator sees all 54 pages (saw ${m.length})`);
let v = await axeRun(d);
check(v.length === 0, `axe WCAG A/AA, light theme: ${v.join(', ') || 'no violations'}`);
await d.selectOption('.preview-bar select >> nth=1', 'offline');
check((await d.textContent('.status')).includes('Offline · 3 waiting'), 'offline status is in words');
await d.check('.preview-bar input[type=checkbox]');
check((await d.textContent('.training')).includes('Training mode'), 'training banner shows');
await d.screenshot({ path: `${out}/desktop-admin-offline-training.png` });
await d.click('button[aria-label="Dark mode"]');
v = await axeRun(d);
check(v.length === 0, `axe WCAG A/AA, dark theme: ${v.join(', ') || 'no violations'}`);
await d.screenshot({ path: `${out}/desktop-dark.png` });

// every pickable theme: no axe colour-contrast violation on the dashboard
await d.click('button[aria-label="Light mode"]');
await d.uncheck('.preview-bar input[type=checkbox]');
const ids = await d.$$eval('.preview-bar select >> nth=2 >> option', (o) => o.map((x) => x.value)).catch(() => null)
  ?? await d.evaluate(() => [...document.querySelectorAll('.preview-bar select')[2].options].map((o) => o.value));
const bad = [];
for (const id of ids) {
  await d.evaluate((v) => { const s = document.querySelectorAll('.preview-bar select')[2]; s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, id);
  const r = await d.evaluate(async () => (await window.axe.run(document, { runOnly: ['color-contrast'] })).violations.length);
  if (r) bad.push(id);
}
check(bad.length === 0, `colour contrast on all ${ids.length} themes: ${bad.length ? 'fails on ' + bad.join(', ') : 'all pass'}`);

// phone
const ph = await page({ width: 390, height: 844 });
check(await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');
check(!(await ph.isVisible('.side nav a >> nth=0')), 'phone: menu hidden until opened');
await ph.screenshot({ path: `${out}/phone-home.png` });
await ph.click('.menu-btn');
check(await ph.isVisible('.side nav a >> nth=0'), 'phone: menu button opens the menu');
await ph.screenshot({ path: `${out}/phone-menu.png` });

check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
server.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
