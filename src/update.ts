// Keeps every RxPOS device on the newest build published at rxposug.com:
//   web      the service worker fetches the new files; the page reloads itself
//   Windows  the app downloads only the files that changed and swaps them in (electron/updater.cjs, with rollback)
//   Android  the Capgo updater (MPL-2.0) installs the build's archive (rolls back if the new build doesn't start)
// An update is only applied when nothing is in progress: no open sale or dialog, nobody typing, or the app is in the
// background. The open sale, Add Stock delivery and held sales are kept on the device anyway (see POS / Add Stock).
import { DEFAULT_CLOUD } from './cloud.ts';
import { isElectron, isAndroid, isWeb } from './platform.ts';

/* global __RXPOS_BUILD__, __RXPOS_LABEL__, __RXPOS_VERSION__ */
export const BUILD = typeof __RXPOS_BUILD__ !== 'undefined' ? __RXPOS_BUILD__ : 0;
export const LABEL = typeof __RXPOS_LABEL__ !== 'undefined' ? __RXPOS_LABEL__ : '1.0 (development)';
/** The release number (package.json), as people read it: 1.16.0 */
export const VERSION = typeof __RXPOS_VERSION__ !== 'undefined' ? __RXPOS_VERSION__ : 'dev';
// The newest installer / APK this code knows; version.json's `shell` (scripts/release-files.mjs) is the oldest one a
// build runs on, so it is never above these. The Android app is shell 2 from 1.42 (Capacitor 8, Android 16): /api/version
// reports `androidShell` to it as `shell`
const ANDROID_SHELL = 2;
const WINDOWS_SHELL = 4; // 2: receipt printers on a serial (COM) port (electron/printer.cts); 3: opens in full screen, Minimise button; 4: no title bar, the window buttons are in the top bar
const SHELL = isAndroid ? ANDROID_SHELL : WINDOWS_SHELL;
const CHECK_EVERY = 10 * 60e3;
const DOWNLOAD_LIMIT = 4 * 60e3; // the archive is about 2 MB

let state = { status: 'current', latest: null, error: '', percent: 0 }; // status: current | checking | downloading | ready | shell | error
const listeners = new Set<any>();
const set = (patch: any) => { state = { ...state, ...patch }; listeners.forEach((f) => f(state)); };
export const updateState = () => state;
export function onUpdate(fn: any): () => void { listeners.add(fn); fn(state); return () => listeners.delete(fn); }

let capgo = null, bundleId: null = null;
// Run fn with the Capgo plugin. Never return the plugin itself from an async function or a .then(): Capacitor's plugin
// proxy answers every property, `then` included, so awaiting it calls the native "then" and the await never finishes
// (Android 1.0 hung on "Downloading…" and never told the updater it had started fine).
const withPlugin = async (fn: any) => fn((capgo ??= await import('@capgo/capacitor-updater')).CapacitorUpdater);
// The bundle comes only from our own cloud: an absolute or protocol-relative `zip` naming another host is refused
const zipUrl = (zip: any) => {
  const u = new URL(String(zip || ''), DEFAULT_CLOUD);
  if (u.origin !== new URL(DEFAULT_CLOUD).origin) throw new Error('The update file is not on the RxPOS cloud, so it was not downloaded.');
  return u.href;
};
const versionUrl = () => (isAndroid ? DEFAULT_CLOUD + '/api/version' : './version.json');

/** Ask for the newest build; download it when it is newer than this one */
export async function checkForUpdate() {
  if (!BUILD || state.status === 'downloading' || state.status === 'ready') return state;
  if (isElectron) {
    if (!window.rxposShell) return state;
    set({ status: 'checking' });
    const r = await window.rxposShell.check().catch((e: any) => ({ status: 'error', error: e.message }));
    set(r.status === 'ready' ? { status: 'ready', latest: r } : { status: r.status === 'shell' ? 'shell' : r.status === 'error' ? 'error' : 'current', latest: r, error: r.error || '' });
    return state;
  }
  if (!navigator.onLine) return state;
  set({ status: 'checking' });
  try {
    const res = await fetch(versionUrl() + '?t=' + Date.now(), { cache: 'no-store' });
    const latest = res.ok ? await res.json() : null;
    if (!latest?.build || latest.build <= BUILD) return set({ status: 'current', latest }), state;
    if ((latest.shell || 1) > SHELL) return set({ status: 'shell', latest }), state;
    if (isAndroid) {
      set({ status: 'downloading', latest, percent: 0 });
      await withPlugin(async (u: any) => {
        // Capgo waits for its download worker with no time limit, and the worker retries some failures for ever: give up
        // after DOWNLOAD_LIMIT so the app shows why and tries again at the next check instead of "Downloading…" for ever
        const progress = await u.addListener('download', (e: any) => { if (e?.percent > (state.percent || 0)) set({ percent: e.percent }); }).catch(() => null);
        let timer;
        try {
          const b = await Promise.race([
            u.download({ url: zipUrl(latest.zip), version: String(latest.build), checksum: latest.zipSha256 }),
            new Promise((_, no) => { timer = setTimeout(() => no(new Error(`The download stopped at ${state.percent || 0}%. It will try again by itself; check the internet if this repeats.`)), DOWNLOAD_LIMIT); }),
          ]);
          bundleId = b.id;
          await u.next({ id: b.id }); // used at the next start even if it is never idle before then
        } finally { clearTimeout(timer); progress?.remove(); }
      });
    }
    set({ status: 'ready', latest });
  } catch (e: any) {
    set({ status: 'error', error: e.message || 'Update check failed' });
  }
  return state;
}

/** Switch to the downloaded build now */
let applying = false;
export async function applyUpdate() {
  if (state.status !== 'ready' || applying) return; // the idle timer and leaving the app can fire together
  applying = true;
  try { localStorage.setItem('rxpos-updated-from', String(BUILD)); } catch { /* ignore */ }
  try {
    if (isElectron) window.rxposShell?.apply();
    else if (isAndroid && bundleId) await withPlugin((u: any) => u.set({ id: bundleId }));
    else location.reload();
  } finally { applying = false; }
}

/** The "Update now" button: get the newest build and switch to it straight away (the open sale and drafts are kept) */
export async function updateNow() {
  if (!BUILD) return { status: 'error', error: 'This is a development copy: updates come from the build instead' };
  if (state.status !== 'ready') await checkForUpdate();
  if (state.status === 'ready') { await applyUpdate(); return state; }
  return state;
}

// ---- when is it safe to switch? ----
let lastInput = Date.now();
let unsent = 0;
/** The store reports how many changes haven't reached the cloud (the web version keeps them in memory: no reload then) */
export const setUnsent = (n: number) => { unsent = n; };
const busy = () => {
  if (unsent > 0 && isWeb) return true; // a reload would lose them: wait until they are sent
  if (document.querySelector('.modal, .cart-line, tr.new-line')) return true;
  const a = document.activeElement as HTMLInputElement | null;
  return !!(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.value);
};
const idle = () => document.visibilityState === 'hidden' || (Date.now() - lastInput > 90e3 && !busy());

let started = false;
/** Start checking (once, at app start). Tells the Android updater the build started fine, so it won't roll back. */
export function startUpdates() {
  if (started || !BUILD) return;
  started = true;
  if (isAndroid) withPlugin((u: any) => u.notifyAppReady()).catch(() => {});
  if (isElectron) {
    window.rxposShell?.ready();
    window.rxposShell?.onUpdateReady((info: any) => set({ status: 'ready', latest: info }));
  }
  ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, () => { lastInput = Date.now(); }, { passive: true, capture: true }));
  setTimeout(checkForUpdate, 20e3);
  setInterval(checkForUpdate, CHECK_EVERY);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); else if (state.status === 'ready' && !(unsent > 0 && isWeb)) applyUpdate(); });
  window.addEventListener('online', () => checkForUpdate());
  setInterval(() => { if (state.status === 'ready' && idle()) applyUpdate(); }, 15e3);
}

/** The build this device came from before its last update (shown once as "Updated"), then forgotten */
export function justUpdated() {
  try {
    const from = Number(localStorage.getItem('rxpos-updated-from'));
    if (from && from !== BUILD) { localStorage.removeItem('rxpos-updated-from'); return true; }
  } catch { /* ignore */ }
  return false;
}
