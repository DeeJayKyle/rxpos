// Settings that belong to this device only (not shared with the pharmacy): screen layout, text size, double-tap zoom,
// screen rotation, sounds, badges and keeping the Windows app in the tray. Stored in localStorage.
import { isAndroid, isElectron, isTouch } from './platform.ts';

const KEY = 'rxpos-device';
const DEFAULTS = { view: 'auto', zoom: 1, doubleTap: true, rotation: 'auto', badges: true, tray: true, volume: 0.7, sounds: {}, navStyle: 'sidebar', fullScreen: true };
let cache: Record<string, any> | null = null;
const listeners = new Set<any>();

export function deviceSettings(): Record<string, any> {
  if (cache) return cache;
  try { cache = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { cache = { ...DEFAULTS }; }
  return cache!;
}
export function setDevice(patch: any) {
  cache = { ...deviceSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* private window: works until closed */ }
  applyDevice();
  listeners.forEach((f) => f(cache));
}
export const onDevice = (fn: any): (() => void) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Layout widths for the view switch. Desktop view lays the page out like a PC screen; pinch or double-tap to read. */
const VIEWPORT: Record<string, any> = {
  auto: 'width=device-width, initial-scale=1.0, viewport-fit=cover',
  phone: 'width=430, viewport-fit=cover',
  desktop: 'width=1280, viewport-fit=cover',
};

export function applyDevice() {
  const s = deviceSettings();
  const meta = document.querySelector('meta[name=viewport]');
  if (meta) meta.setAttribute('content', VIEWPORT[s.view] || VIEWPORT.auto);
  document.documentElement.dataset.view = s.view;
  // compact tables (2026-11-18): 36 px rows on every table, for long lists on a PC
  if (s.compactTables) document.documentElement.dataset.density = 'compact'; else delete document.documentElement.dataset.density;
  // 1.46: the side menu light or dark on this device, whatever the theme (styles/sidetone.css)
  if (s.railLabels === false) document.documentElement.dataset.railLabels = 'off'; else delete document.documentElement.dataset.railLabels; // 1.46
  if (s.topbar === 'classic') document.documentElement.dataset.topbar = 'classic'; else delete document.documentElement.dataset.topbar; // 1.46
  document.documentElement.dataset.tiles = s.dashTiles === 'calm' ? 'calm' : 'bold'; // 1.52.1 (the owner's choice, 29 Dec 2026): the solid colour cards by default, calm on request
  document.documentElement.dataset.coded = s.colours === 'theme' ? 'theme' : 'meaning'; // 1.53: pages and buttons coloured by what they mean (styles/meaning.css), or only the theme's colours
  if (s.sideTone === 'light' || s.sideTone === 'dark') document.documentElement.dataset.side = s.sideTone; else delete document.documentElement.dataset.side;
  setZoom(s.zoom);
  if (isAndroid) lockRotation(s.rotation);
  window.rxposShell?.setTray?.(s.tray !== false);
}

let tapZoom = 1;
function setZoom(z: any) {
  const v = Math.round(Math.min(1.6, Math.max(0.8, Number(z) || 1)) * tapZoom * 100) / 100;
  document.documentElement.style.zoom = v === 1 ? '' : String(v);
  document.documentElement.style.setProperty('--z', v === 1 ? '' : String(v)); // what the screen's own height is divided by (scripts/zoom-units.mjs)
}

async function lockRotation(mode: string) {
  try {
    const { ScreenOrientation } = await import('@capacitor/screen-orientation');
    if (mode === 'portrait' || mode === 'landscape') await ScreenOrientation.lock({ orientation: mode });
    else await ScreenOrientation.unlock();
  } catch { /* older installed app without the plugin: the system rotation setting applies */ }
}

/** Double-tap on empty space (not on a button, field or list) zooms in; double-tap again zooms back out */
function watchDoubleTap() {
  let last = 0, lx = 0, ly = 0;
  window.addEventListener('pointerup', (e: any) => {
    if (e.pointerType !== 'touch' || !deviceSettings().doubleTap || deviceSettings().view === 'desktop') return; // desktop view: the system's own double-tap zoom
    if (e.target.closest('button, a, input, select, textarea, label, [role=button], .product, .cart-line, tr, .bubble, .sheet-handle, .spotlight')) { last = 0; return; }
    const t = Date.now();
    if (t - last < 300 && Math.hypot(e.clientX - lx, e.clientY - ly) < 30) {
      last = 0;
      const y = e.clientY, before = window.scrollY;
      tapZoom = tapZoom === 1 ? 1.35 : 1;
      setZoom(deviceSettings().zoom);
      const main = document.querySelector('.content');
      if (main && tapZoom > 1) main.scrollTop += (y - 120) * 0.35; // keep what was tapped roughly in view
      else window.scrollTo(0, before);
      return;
    }
    last = t; lx = e.clientX; ly = e.clientY;
  }, { passive: true });
}

let started = false;
export function startDevice() {
  if (started) return;
  started = true;
  applyDevice();
  // 1.46 (Windows app): Ctrl + / Ctrl − / Ctrl 0 and Ctrl + wheel change this "Text size", in the same steps as the slider
  window.rxposShell?.onZoomStep?.((step: number) => setDevice({ zoom: step ? Math.round(Math.min(1.6, Math.max(0.8, (Number(deviceSettings().zoom) || 1) + step * 0.05)) * 100) / 100 : 1 }));
  window.rxposShell?.onZoomAdopt?.((z: number) => setDevice({ zoom: Math.round(Math.min(1.6, Math.max(0.8, (Number(deviceSettings().zoom) || 1) * z)) * 100) / 100 }));
  if (isTouch || isAndroid) watchDoubleTap();
}

export const canSwitchView = isTouch || isAndroid;
export const canRotate = isAndroid;
export const hasTray = isElectron;
