// Windows app updates: the newest build's files come from rxposug.com (dist/version.json lists each file with its
// SHA-256). Only files that changed are downloaded; each is checked before use. Builds are kept in
// <userData>/web/<build>/ and served in place of the installed dist/ files under the SAME file:// addresses, so the
// offline database (stored per address) is untouched. A new build that doesn't report "ready" within 40 s of loading
// is marked bad and the previous one comes back.
const { app, protocol, net, ipcMain } = require('electron') as typeof import('electron');
const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');
const crypto = require('crypto') as typeof import('crypto');
const { pathToFileURL, fileURLToPath } = require('url') as typeof import('url');

/** A downloaded build: its number and the folder it is kept in */
type Build = { build: number; dir: string };
/** dist/version.json: the build and each file with its size and SHA-256 */
type Manifest = { build: number; label?: string; shell?: number; files: { path: string; size: number; sha256: string }[] };
type CheckResult = { status: 'current' | 'shell' | 'ready'; label?: string; build: number };
type Win = InstanceType<typeof import('electron').BrowserWindow>;

const CLOUD = process.env.RXPOS_UPDATE_URL || 'https://rxposug.com'; // tests point this at a local copy
const SHELL = 1; // what this installer can run (see scripts/release-files.mjs)
const dist = path.join(__dirname, '..', 'dist');
let root: string, stateFile: string, state: { active: Build | null; prev: Build | null; trial: boolean; bad: number[] } = { active: null, prev: null, trial: false, bad: [] };
let win: Win | null = null, inflight: Promise<CheckResult> | null = null, readyTimer: any = null;

const readJson = (f: string): any => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const save = () => { try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(state)); } catch (e) { console.error('updater state', e); } };
const bundled = () => readJson(path.join(dist, 'version.json'))?.build || 0;
const usable = (b: Build | null): any => b && !state.bad.includes(b.build) && fs.existsSync(path.join(b.dir, 'index.html'));
const active = (): Build | null => (usable(state.active) && state.active!.build > bundled() ? state.active : null);
const running = () => active()?.build || bundled();
/** Folders to look in for a file, newest first: a chunk of the build still on screen is found even after a switch */
// A download no newer than the installed files is never used: after an installer brings a newer build, an older
// downloaded copy kept as a fallback must not hide the installed one (1.44.0: tills kept showing the 12 Dec build).
const newer = (b: Build | null): any => usable(b) && b!.build > bundled();
const sources = () => [active()?.dir, newer(state.prev) ? state.prev!.dir : null, dist].filter(Boolean) as string[];
const sha256 = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');

function register() {
  root = path.join(app.getPath('userData'), 'web');
  stateFile = path.join(root, 'state.json');
  state = { ...state, ...(readJson(stateFile) || {}) };
  // an installer newer than the downloads: forget them and remove their folders, the installed files run
  const b = bundled();
  if ((state.active && state.active.build <= b) || (state.prev && state.prev.build <= b)) {
    if (state.active && state.active.build <= b) { state.active = null; state.trial = false; }
    if (state.prev && (state.prev.build <= b || !state.active)) state.prev = null;
    save(); cleanup();
  }
  const within = (base: string, p: string) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  protocol.handle('file', (req) => {
    let target = fileURLToPath(req.url);
    const rel = path.relative(dist, target);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      for (const dir of sources()) { const f = path.join(dir, rel); if (fs.existsSync(f)) { target = f; break; } }
    }
    // 1.7 only serve files from the installed app folder (dist) or a downloaded build (root); never arbitrary disk
    // paths reached by traversal or an absolute file:// URL.
    if (!within(dist, target) && !within(root, target)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(target).href, { bypassCustomProtocolHandlers: true });
  });
  ipcMain.on('rxpos:ready', () => {
    clearTimeout(readyTimer);
    if (state.trial) { state.trial = false; save(); cleanup(); }
  });
  ipcMain.handle('rxpos:check', () => check());
  // This Device → App version: which copy runs (the installed files or a downloaded update) and the builds kept
  ipcMain.handle('rxpos:update-info', () => ({ running: running(), installed: bundled(), source: active() ? 'downloaded' : 'installed',
    downloads: (() => { try { return fs.readdirSync(root).filter((n) => /^\d+$/.test(n)).map(Number).sort(); } catch { return []; } })(), bad: state.bad }));
  // "Repair updates": forget every download and run the installed files (the fix for a till stuck on an old copy)
  ipcMain.handle('rxpos:update-repair', () => {
    clearTimeout(readyTimer);
    state = { active: null, prev: null, trial: false, bad: [] }; save(); cleanup();
    setTimeout(() => win?.webContents.reload(), 300);
    return { running: bundled() };
  });
  ipcMain.on('rxpos:apply', () => win?.webContents.reload());
}

/** Watch a freshly switched build: no "ready" in time → back to the previous one */
function attach(w: Win) {
  win = w;
  w.webContents.on('did-finish-load', () => {
    clearTimeout(readyTimer);
    if (!state.trial || !active()) return;
    readyTimer = setTimeout(() => {
      console.error('updater: build', state.active!.build, 'did not start, going back');
      state.bad = [...new Set([...state.bad, state.active!.build])].slice(-10);
      state.active = usable(state.prev) ? state.prev : null; state.prev = null; state.trial = false;
      save(); w.webContents.reload();
    }, Number(process.env.RXPOS_READY_TIMEOUT) || 40e3);
  });
  setTimeout(() => check().catch(() => {}), 30e3);
  setInterval(() => check().catch(() => {}), 30 * 60e3);
}

/**
 * The newest build's manifest. The site answers an unknown address with the app's own page (single-page app), so a
 * missing or half-deployed version.json arrives as HTML with status 200: read it as text, and fall back to the cloud's
 * /api/version (the same file, the address the Android app uses) before giving up with a plain reason.
 */
async function manifest(): Promise<Manifest> {
  let reason = '';
  for (const u of ['/version.json', '/api/version']) {
    try {
      const res = await net.fetch(CLOUD + u + '?t=' + Date.now(), { cache: 'no-store' });
      const text = await res.text();
      if (!res.ok) { reason = `the update server answered ${res.status}`; continue; }
      const m = JSON.parse(text);
      if (m && m.build && Array.isArray(m.files)) return m;
      reason = 'the update server sent no build information';
    } catch (e: any) {
      reason = e instanceof SyntaxError ? 'the update server sent a web page instead of update information' : (e.message || String(e));
    }
  }
  throw new Error(`Couldn't check for updates: ${reason}. RxPOS keeps working; it will try again later.`);
}

function check(): Promise<CheckResult> {
  return (inflight ??= (async (): Promise<CheckResult> => {
    const m = await manifest();
    if (!m.build || m.build <= running() || state.bad.includes(m.build)) return { status: 'current', label: m.label, build: m.build };
    if ((m.shell || 1) > SHELL) return { status: 'shell', label: m.label, build: m.build };
    if (state.active?.build === m.build && usable(state.active)) return { status: 'ready', label: m.label, build: m.build };
    // 2026-11-17 audit: the build number becomes a folder name, so it must be a whole number: '../../Startup' used to
    // pass (a text compares as newer) and let the manifest delete and fill any folder the user can write to
    if (!Number.isSafeInteger(m.build) || m.build <= 0) throw new Error('The update server sent a build number that is not valid.');
    const dir = path.join(root, String(m.build)), tmp = dir + '.part';
    if (path.dirname(dir) !== path.resolve(root)) throw new Error('The update server sent a build number that is not valid.');
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of m.files) {
      if (typeof f.path !== 'string' || f.path.includes('..') || f.path.includes('\\') || path.isAbsolute(f.path) || /^[a-z]:/i.test(f.path)) continue;
      const out = path.join(tmp, f.path);
      if (path.relative(tmp, out).startsWith('..')) continue;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      // the same file already on this computer (unchanged since the last build): copy it instead of downloading
      const have = sources().map((d) => path.join(d, f.path)).find((p) => fs.existsSync(p) && fs.statSync(p).size === f.size && sha256(fs.readFileSync(p)) === f.sha256);
      if (have) { fs.copyFileSync(have, out); continue; }
      const r = await net.fetch(CLOUD + '/' + f.path.split('/').map(encodeURIComponent).join('/'));
      if (!r.ok) throw new Error(`Download of ${f.path} failed (${r.status})`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (sha256(buf) !== f.sha256) throw new Error(`${f.path} arrived damaged`);
      fs.writeFileSync(out, buf);
    }
    fs.writeFileSync(path.join(tmp, 'version.json'), JSON.stringify(m));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);
    state.prev = active() || (newer(state.prev) ? state.prev : null); state.active = { build: m.build, dir }; state.trial = true;
    save();
    win?.webContents.send('rxpos:update-ready', { status: 'ready', label: m.label, build: m.build });
    return { status: 'ready', label: m.label, build: m.build };
  })().finally(() => { inflight = null; }));
}

/** Keep the running build and the one before it; remove older downloads */
function cleanup() {
  const keep = new Set([state.active?.dir, state.prev?.dir].filter(Boolean).map((d) => path.basename(d!)));
  try { for (const n of fs.readdirSync(root)) if (/^\d+(\.part)?$/.test(n) && !keep.has(n)) fs.rmSync(path.join(root, n), { recursive: true, force: true }); } catch { /* nothing to clean */ }
}

module.exports = { register, attach };
