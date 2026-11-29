/* global document, location, HTMLInputElement -- page.evaluate callbacks run in the browser */
// Records the website's short how-to clips (#/learn/videos) from the real app, with a made-up pharmacy on a
// throw-away local cloud (the hub, as in `npm test`; nothing touches the real cloud). Silent, with captions drawn on the
// page, saved as small MP4s in public/videos/ (the website only: they are left out of the Windows and Android apps).
// Needs `npm run build` done, Playwright's Chromium, and ffmpeg.   node scripts/record-site-videos.mjs
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 8791, BASE = `http://localhost:${PORT}`, OWNER = 'local-owner-key-0123456789abcdef';
const out = path.join(root, 'public', 'videos');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rxpos-videos-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();

const hub = spawn(process.execPath, ['--no-warnings', path.join(root, 'server', 'hub.mjs'), '--port', String(PORT), '--data', path.join(tmp, 'state'), '--web', path.join(root, 'dist')], {
  cwd: root, stdio: 'ignore', env: { ...process.env, RXPOS_TEST_CLOUD: '1', RXPOS_SYNC_KEY: 'local-test-sync-key-0123456789abcdef', RXPOS_OWNER_KEY: OWNER, PUBLIC_URL: BASE, RXPOS_TRUST_PROXY: '1' } });
const stop = () => { try { hub.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).status < 500) break; } catch { /* starting */ } await wait(500); }
const owner = (p, body) => fetch(BASE + '/api/owner' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + OWNER }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

// ---- a made-up pharmacy ----
const t = await owner('/tenants', { name: 'Sample Hill Pharmacy', admin: { name: 'Amina Nakato', email: 'amina@sample.rx', password: 'sample-pass-1234' } });
const slug = t.tenant.slug, tid = t.tenant.id;
await owner('/tenants/' + tid, { features: { catalog: false } });
const meds = [
  ['Amoxicillin 500mg Capsules', 'Capsules', 'Capsule', 500, 300, 140, 300], ['Paracetamol 500mg Tablets', 'Tablets', 'Tablet', 100, 50, 900, 400],
  ['Artemether/Lumefantrine 80/480mg', 'Tablets', 'Tablet', 18000, 12000, 12, 25], ['ORS Sachets', 'Sachets', 'Sachet', 500, 250, 400, 280],
  ['Salbutamol 100mcg Inhaler', 'Inhalers', 'Inhaler', 25000, 17000, 3, 200], ['Cetirizine 10mg Tablets', 'Tablets', 'Tablet', 200, 90, 60, 350],
  ['Omeprazole 20mg Capsules', 'Capsules', 'Capsule', 300, 150, 200, 20], ['Metformin 500mg Tablets', 'Tablets', 'Tablet', 150, 70, 500, 500],
];
const records = [];
meds.forEach(([name, form, unit, price, cost, qty, expDays], i) => {
  records.push({ t: 'products', id: 'p' + i, rec: { name, form, unit, price, cost, reorder: 20 } });
  records.push({ t: 'batches', id: 'b' + i, rec: { productId: 'p' + i, batch: 'B' + (20 + i), expiry: day(expDays), cost } });
  records.push({ t: 'movements', id: 'm' + i, rec: { productId: 'p' + i, qty, type: 'Opening stock', batchId: 'b' + i, branchId: 'main', date: ago(24 * 7) } });
});
[[0, 4, 50], [1, 20, 40], [3, 6, 30], [5, 10, 20], [0, 2, 10], [7, 30, 5]].forEach(([pi, q, h], k) => records.push({ t: 'movements', id: 's' + k, rec: { productId: 'p' + pi, qty: -q, type: 'Sale', ref: 'R' + (100 + k), user: 'Amina Nakato', batchId: 'b' + pi, branchId: 'main', date: ago(h) } }));
await owner('/tenants/' + tid + '/records', { records });

// ---- recording ----
const b = await chromium.launch();
const caption = (p, text) => p.evaluate((x) => {
  let c = document.getElementById('rx-cap');
  if (!c) { c = document.createElement('div'); c.id = 'rx-cap'; c.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:99999;background:rgba(11,29,34,.92);color:#fff;font:600 22px/1.35 Inter,system-ui,sans-serif;padding:14px 24px;border-radius:14px;max-width:80%;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.3);transition:opacity .2s'; document.body.appendChild(c); }
  c.textContent = x;
}, text);
const setInput = (p, sel, v) => p.evaluate(([s, val]) => { const i = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, val); i.dispatchEvent(new Event('input', { bubbles: true })); }, [sel, v]);
const typeSlow = async (p, sel, text) => { await p.click(sel); for (let i = 1; i <= text.length; i++) { await setInput(p, sel, text.slice(0, i)); await wait(90); } };
const clickProduct = (p, re) => p.evaluate((src) => [...document.querySelectorAll('.product')].find((x) => new RegExp(src).test(x.innerText))?.click(), re);

async function clip(name, fn) {
  const dir = path.join(tmp, name);
  const c = await b.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir, size: { width: 1280, height: 800 } } });
  const p = await c.newPage();
  await p.goto(BASE + '/' + slug); await p.evaluate(() => { for (const id of ['pos', 'dashboard', 'inventory', 'expiry']) localStorage.setItem('rxpos-tip:' + id, '1'); });
  await p.fill('input[autocomplete=username]', 'amina@sample.rx'); await p.fill('input[type=password]', 'sample-pass-1234');
  await p.evaluate(() => [...document.querySelectorAll('form button')].find((x) => /^Sign in/.test(x.textContent.trim()))?.click());
  await p.waitForSelector('.sidebar', { timeout: 30000 }); await wait(2500);
  const start = Date.now();
  await fn(p, c);
  await wait(800);
  const video = p.video(); await c.close();
  const src = await video.path();
  // cut the sign-in off the start, and keep the file small (no sound)
  const total = (Date.now() - start) / 1000;
  const dst = path.join(out, name + '.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-' + total.toFixed(1), '-i', src, '-an', '-vf', 'scale=1280:-2,fps=24', '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dst]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', dst, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', path.join(out, name + '.jpg')]);
  console.log(name, (fs.statSync(dst).size / 1024).toFixed(0) + ' KB', total.toFixed(0) + ' s');
}
const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1500); };

fs.mkdirSync(out, { recursive: true });
await clip('make-a-sale', async (p) => {
  await go(p, '#/pos');
  await caption(p, 'Press F2 for the till. Type part of a name or scan the barcode.'); await wait(2200);
  await typeSlow(p, '.search-row input', 'amox'); await wait(700);
  await clickProduct(p, 'Amoxicillin'); await wait(700); await clickProduct(p, 'Amoxicillin'); await wait(900);
  await caption(p, 'The oldest batch is sold first, and its expiry shows on every item.'); await wait(2600);
  await typeSlow(p, '.search-row input', 'para'); await wait(600);
  await clickProduct(p, 'Paracetamol'); await wait(1200);
  await caption(p, 'Choose how they pay: cash, MoMo, Airtel Money, card, insurance or credit.'); await wait(2800);
  await caption(p, 'Press F9 to charge. The receipt prints if you have a printer.'); await wait(1200);
  await p.keyboard.press('F9'); await wait(2800);
});
await clip('your-day-on-the-dashboard', async (p) => {
  await go(p, '#/');
  await caption(p, 'The dashboard: today\'s sales, profit and expenses at a glance.'); await wait(3200);
  await caption(p, 'Batches expiring soon are listed, so you sell them first.'); await p.mouse.wheel(0, 500); await wait(3000);
  await p.mouse.wheel(0, 500); await wait(2200);
  await go(p, '#/expiry');
  await caption(p, 'Expiry: every batch by date, to sell first, write off or return.'); await wait(3600);
});
await clip('stock-and-expiry', async (p) => {
  await go(p, '#/inventory');
  await caption(p, 'Inventory: stock per medicine, with batches and expiry.'); await wait(3200);
  await p.mouse.wheel(0, 400); await wait(2000);
  await caption(p, 'Low stock shows up before you run out, from what really sold.'); await wait(3200);
});
await b.close();
stop();
fs.rmSync(tmp, { recursive: true, force: true });
