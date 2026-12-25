// Windows app self-update (electron/updater.cjs): start the app, find a newer build, switch to it, keep the
// device's data, survive a restart, and roll back a broken build. Serves a copy of dist/ as the "newer build".
//   npm run build && node tests/electron-update.mjs      (Linux needs xvfb-run; Windows runs as is)
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import puppeteer from 'puppeteer-core';
import { buildElectron } from '../scripts/build-electron.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = path.join(root, 'tests', '.state', 'electron-update'); // (arguments from run-all.mjs are not needed)
fs.rmSync(S, { recursive: true, force: true }); fs.mkdirSync(S + '/home', { recursive: true });
fs.cpSync(path.join(root, 'dist'), S + '/srv', { recursive: true });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
{ // the "newer build": the same files, with a marker in index.html
  const m = JSON.parse(fs.readFileSync(S + '/srv/version.json'));
  const idx = fs.readFileSync(S + '/srv/index.html', 'utf8').replace('<title>', '<meta name="rxpos-test" content="UPDATED-MARKER" /><title>');
  fs.writeFileSync(S + '/srv/index.html', idx);
  Object.assign(m.files.find((f) => f.path === 'index.html'), { size: Buffer.byteLength(idx), sha256: sha(idx) });
  m.build += 100; m.label = '1.0 · test-newer';
  fs.writeFileSync(S + '/srv/version.json', JSON.stringify(m));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} ${x}`); };
// Serves the newer build the way Cloudflare Pages serves rxposug.com: host settings files (_headers …) are never served
// as files, and an unknown address gets the app's page (index.html, status 200). A plain file server hid that every
// Windows update failed on _headers.
const srvRoot = S + '/srv';
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  let file = path.join(srvRoot, p || 'index.html');
  if (/(^|\/)_[^/]*$/.test(p) || !file.startsWith(srvRoot) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(srvRoot, 'index.html');
  res.writeHead(200); res.end(fs.readFileSync(file));
}).listen(8799);
// the shell Electron loads (electron/*.cjs) from its TypeScript: the engine's build (rebuild/engine) doesn't make it
buildElectron();
const electron = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
// Electron 43 no longer downloads its binary on npm install (its install-electron step does): fetch it when missing
if (!fs.existsSync(electron)) {
  const r = spawnSync(process.execPath, [path.join(root, 'node_modules', 'electron', 'install.js')], { cwd: root, stdio: 'inherit', timeout: 240000 });
  if (r.status !== 0 || !fs.existsSync(electron)) { console.log('Error: could not download the Electron binary'); console.log('\n0 passed, 1 failed'); process.exit(1); }
}
const cmd = process.platform === 'linux' ? ['xvfb-run', ['-a', electron]] : [electron, []];
// Linux: no Chromium sandbox for this headless test run (root can't use it, and Ubuntu 24.04's runners block the
// unprivileged namespaces it needs for everyone else, so Electron would not start on GitHub); the app itself is unchanged
const start = () => spawn(cmd[0], [...cmd[1], ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--remote-debugging-port=9333', root],
  { env: { ...process.env, HOME: S + '/home', XDG_CONFIG_HOME: S + '/home/.config', APPDATA: S + '/home/.config', RXPOS_UPDATE_URL: 'http://localhost:8799', RXPOS_READY_TIMEOUT: '8000' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
// stop the app and everything it started (xvfb-run leaves Electron running otherwise)
const stop = (c) => { try { process.platform === 'win32' ? spawn('taskkill', ['/pid', String(c.pid), '/T', '/F']) : process.kill(-c.pid, 'SIGTERM'); } catch { /* gone */ } setTimeout(() => { try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }, 1500); };
const connect = async () => { for (let i = 0; i < 40; i++) { try { return await puppeteer.connect({ browserURL: 'http://localhost:9333' }); } catch { await wait(500); } } throw new Error('no electron'); };
const mark = (p) => p.evaluate(() => document.querySelector('meta[name=rxpos-test]')?.content || 'installed');
const page = async (b) => { for (let i = 0; i < 40; i++) { const p = (await b.pages()).find((x) => x.url().startsWith('file:')); if (p) return p; await wait(500); } throw new Error('no page'); };
let el = start(); let log = ''; el.stderr.on('data', (d) => (log += d)); el.stdout.on('data', (d) => (log += d));
try {
  let b = await connect(); let p = await page(b); await wait(2500);
  check('the Windows app starts from the installed files', (await mark(p)) === 'installed', await mark(p));
  await p.evaluate(() => localStorage.setItem('rxpos-test-keep', 'still-here'));
  const r = await p.evaluate(() => window.rxposShell.check());
  check('it finds and downloads the newer build', r.status === 'ready' && r.label === '1.0 · test-newer', JSON.stringify(r));
  const dirs = fs.readdirSync(S + '/home/.config/PharmaPOS/web');
  check('the downloaded files are kept in the app data folder', dirs.some((d) => /^\d+$/.test(d)), dirs.join(','));
  await p.evaluate(() => window.rxposShell.apply()); await wait(4000);
  p = await page(b);
  check('"Update" switches to the new build under the same address', (await mark(p)) === 'UPDATED-MARKER' && p.url().includes('/dist/index.html'), (await mark(p)) + ' ' + p.url());
  check('data saved on the device is still there after the switch', (await p.evaluate(() => localStorage.getItem('rxpos-test-keep'))) === 'still-here');
  await wait(9000); // past the ready timeout: a build that started fine is not rolled back
  check('a build that starts fine stays', (await mark(p)) === 'UPDATED-MARKER', await mark(p));
  b.disconnect(); stop(el); await wait(2500);
  // restart: it still runs the new build
  el = start(); b = await connect(); p = await page(b); await wait(2500);
  check('after a restart the app still runs the new build', (await mark(p)) === 'UPDATED-MARKER', await mark(p));
  // a broken newer build (never says ready) is rolled back
  const m = JSON.parse(fs.readFileSync(S + '/srv/version.json')); const bad = '<!doctype html><meta name="rxpos-test" content="BROKEN" /><title>BROKEN</title><body>broken';
  fs.writeFileSync(S + '/srv/index.html', bad);
  m.files.find((f) => f.path === 'index.html').sha256 = sha(bad); m.files.find((f) => f.path === 'index.html').size = Buffer.byteLength(bad);
  m.build += 100; fs.writeFileSync(S + '/srv/version.json', JSON.stringify(m));
  const r2 = await p.evaluate(() => window.rxposShell.check());
  await p.evaluate(() => window.rxposShell.apply()); await wait(3000);
  p = await page(b);
  check('a broken build loads…', r2.status === 'ready' && (await mark(p)) === 'BROKEN', await mark(p));
  await wait(12000); p = await page(b);
  check('…and is rolled back to the last good build automatically', (await mark(p)) === 'UPDATED-MARKER', await mark(p));
  const again = await p.evaluate(() => window.rxposShell.check());
  check('the broken build is not downloaded again', again.status === 'current', JSON.stringify(again));
  b.disconnect(); stop(el); await wait(2500);
  // a newer installer over older downloads (1.44.0 on a till that had 1.43.0 and the build before it): the installed
  // files run, not the older copy kept as a fallback, and the old downloads are removed
  const web = S + '/home/.config/PharmaPOS/web', inst = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'version.json'))).build;
  const st = JSON.parse(fs.readFileSync(web + '/state.json'));
  for (const [n, tag] of [[inst - 50, 'OLD-ACTIVE'], [inst - 60, 'OLD-PREV']]) {
    fs.cpSync(path.join(root, 'dist'), `${web}/${n}`, { recursive: true });
    fs.writeFileSync(`${web}/${n}/index.html`, fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8').replace('<title>', `<meta name="rxpos-test" content="${tag}" /><title>`));
  }
  fs.writeFileSync(web + '/state.json', JSON.stringify({ active: { build: inst - 50, dir: `${web}/${inst - 50}` }, prev: { build: inst - 60, dir: `${web}/${inst - 60}` }, trial: false, bad: st.bad }));
  el = start(); b = await connect(); p = await page(b); await wait(2500);
  check('a newer installer over older downloads runs the installed files', (await mark(p)) === 'installed', await mark(p));
  const left = fs.readdirSync(web).filter((d) => /^\d+$/.test(d));
  check('…and the older downloads are removed', !left.includes(String(inst - 50)) && !left.includes(String(inst - 60)), left.join(','));
  const st2 = JSON.parse(fs.readFileSync(web + '/state.json'));
  check('…and forgotten', !st2.active && !st2.prev, JSON.stringify(st2));
  const info = await p.evaluate(() => window.rxposShell.updateInfo());
  check('This Device can tell which copy runs: the installed one', info.source === 'installed' && info.running === inst && info.installed === inst, JSON.stringify(info));
  fs.mkdirSync(`${web}/${inst + 5}`, { recursive: true }); // a leftover download
  await p.evaluate(() => window.rxposShell.repairUpdates()); await wait(2500); p = await page(b);
  const st3 = JSON.parse(fs.readFileSync(web + '/state.json'));
  check('"Repair updates" forgets every download and runs the installed files', !st3.active && !st3.prev && !st3.bad.length && !fs.existsSync(`${web}/${inst + 5}`) && (await mark(p)) === 'installed', JSON.stringify(st3));
  // 1.46 window size and fit: a saved place off every screen (a second monitor unplugged) opens on the main screen
  const off = await p.evaluate(() => window.rxposShell.placeTest({ x: 5000, y: 4000, width: 900, height: 600 }));
  check('a window saved on a screen that is gone opens on the main screen', off.x === undefined && off.y === undefined && off.width <= 900, JSON.stringify(off));
  const on = await p.evaluate(() => window.rxposShell.placeTest({ x: 20, y: 20, width: 400, height: 300 }));
  check('…and one still on a screen keeps its place', on.x === 20 && on.y === 20 && on.width === 400, JSON.stringify(on));
  const half = await p.evaluate(() => window.rxposShell.placeTest({ x: -380, y: 20, width: 400, height: 300 }));
  check('…and one mostly off the screen is brought back', half.x === undefined, JSON.stringify(half));
  // 25 Dec 2026: the app always opens in full screen; Minimise and Close are in the page; switching it off is remembered
  const stateNow = () => { const f = S + '/home/.config/PharmaPOS/window-state.json'; return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; }; // no file yet: nothing remembered
  check('the app opened in full screen by itself', await p.evaluate(() => window.rxposShell.fullscreen()) === true);
  check('…with its own Minimise and Close buttons', await p.evaluate(() => !!document.querySelector('.window-buttons [aria-label="Minimise"]') && !!document.querySelector('.window-buttons [aria-label="Close RxPOS"]') && typeof window.rxposShell.minimize === 'function'));
  await p.evaluate(() => document.querySelector('.window-buttons [aria-label="Restore"]').click()); await wait(900);
  check('Restore makes it a window, for now only', await p.evaluate(() => window.rxposShell.fullscreen()) === false && !stateNow().windowed, JSON.stringify(stateNow()));
  await p.setViewport(null); await wait(300); // the real window, not the test tool's 800 × 600
  check('…with no Windows title bar: the same buttons stay in the top bar', await p.evaluate(() => document.documentElement.dataset.frame === 'own' && !!document.querySelector('.window-buttons [aria-label="Full screen"]') && window.outerHeight - window.innerHeight < 4), await p.evaluate(() => `${window.outerHeight} ${window.innerHeight}`));
  await p.evaluate(() => document.querySelector('.window-buttons [aria-label="Full screen"]').click()); await wait(900);
  check('…and back to full screen', await p.evaluate(() => window.rxposShell.fullscreen()) === true);
  const fsOff = await p.evaluate(() => window.rxposShell.fullscreen(false)); await wait(800);
  check('Full screen switched off is remembered for the next start', fsOff === false && stateNow().windowed === true, JSON.stringify(stateNow()));
  const fsOn = await p.evaluate(() => window.rxposShell.fullscreen(true)); await wait(800);
  check('…and switched on again', fsOn === true && stateNow().windowed === false, JSON.stringify(stateNow()));
  // Open in a new window: one of the app's own pages in a window of its own, with the app's bridge
  await p.evaluate(() => window.open(location.href.split('#')[0] + '#/inventory', 'rxpos-page-test'));
  let second = null; for (let i = 0; i < 30 && !second; i++) { second = (await b.pages()).find((x) => x !== p && /#\/inventory/.test(x.url())); if (!second) await wait(300); }
  check('a page opens in a new window of the app', !!second && (await second.evaluate(() => !!window.rxposShell)), second ? second.url() : 'none');
  // and a web address never opens inside the app
  const before = (await b.pages()).length;
  await p.evaluate(() => window.open('https://example.com/', 'rxpos-page-x')); await wait(1200);
  check('…but a web address never opens inside the app', (await b.pages()).length === before);
  // 25 Dec 2026: closing asks first; No stays, Yes backs up and exits
  const asks = async () => { for (let i = 0; i < 20; i++) { if (await p.evaluate(() => !!document.querySelector('.exit-screen'))) return true; await wait(100); } return false; };
  await p.evaluate(() => document.querySelector('.window-buttons [aria-label="Close RxPOS"]').click());
  check('Close asks "Exit – are you sure?", with the keyboard on No', (await asks()) && (await p.evaluate(() => document.activeElement?.textContent)) === 'No');
  await p.evaluate(() => document.querySelector('.exit-no').click()); await wait(200);
  check('No goes back to RxPOS', await p.evaluate(() => !document.querySelector('.exit-screen')));
  await p.evaluate(() => window.rxposShell.closeWindow()); // the window's own close event, as Alt+F4 and the taskbar's Close
  check('Alt+F4 asks too', await asks());
  await wait(2500);
  check('…and waits for the answer', await p.evaluate(() => !!document.querySelector('.exit-screen')));
  let gone = false; el.once('exit', () => { gone = true; });
  if (second) await second.close().catch(() => {});
  await p.evaluate(() => document.querySelector('.exit-yes').click());
  for (let i = 0; i < 40 && !gone; i++) await wait(250);
  check('Yes backs up and RxPOS exits', gone);
  b.disconnect();
} catch (e) { console.log('Error:', e.message); fail++; console.log(log.slice(-1500).split('\n').map((l) => 'Error:   ' + l).join('\n')); } // shown by run-all
stop(el); srv.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
