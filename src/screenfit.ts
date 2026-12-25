// Window size and fit (1.46): open a page in a new window, and the Windows app's till full-screen mode.
import { isElectron } from './platform.ts';
import { deviceSettings } from './device.ts';

/** One of the app's own pages in a window of its own, beside the till: a Windows app window, or a browser tab */
export function openInNewWindow(route: string) {
  const url = location.href.split('#')[0] + '#' + (route.startsWith('/') ? route : '/' + route);
  if (isElectron) window.open(url, 'rxpos-page-' + Date.now());
  else window.open(url, '_blank', 'noopener');
}

/** Till full-screen mode: the Windows app opens without a title bar on this PC (F11 switches it either way) */
export const canFullScreen = isElectron && !!(typeof window !== 'undefined' && window.rxposShell?.fullscreen);
export const isFullScreen = (): Promise<boolean> => (canFullScreen ? window.rxposShell.fullscreen() : Promise.resolve(false));
export const setFullScreen = (on: boolean): Promise<boolean> => (canFullScreen ? window.rxposShell.fullscreen(on) : Promise.resolve(false));
const fullListeners = new Set<(on: boolean) => void>();
let hearing = false;
/** Told when the window enters or leaves full screen (F11 too); returns "stop telling me" */
export function onFullScreen(fn: (on: boolean) => void): () => void {
  if (canFullScreen && !hearing) { hearing = true; window.rxposShell.onFullscreen?.((on: boolean) => fullListeners.forEach((f) => f(on))); }
  fullListeners.add(fn);
  return () => { fullListeners.delete(fn); };
}

/** The app's main window, not one opened beside it by "Open in a new window" */
export const isMainWindow = () => !String(window.name).startsWith('rxpos-page');
/**
 * 25 Dec 2026 (the owner): the Windows app always opens in full screen, unless This device → Full screen is off. The new
 * Windows app opens that way by itself; an older one (from 1.46) is switched here. Once per start, so after F11 a
 * reload (an update, a sign-out) doesn't take the window back to full screen.
 */
export function openFullScreen() {
  if (!canFullScreen || !isMainWindow() || deviceSettings().fullScreen === false) return;
  try { if (sessionStorage.getItem('rxpos-opened-full')) return; sessionStorage.setItem('rxpos-opened-full', '1'); } catch { return; }
  isFullScreen().then((on) => { if (!on) return setFullScreen(true); }).catch(() => {});
}
/** Minimise the window: the taskbar shows, and opening RxPOS again brings back full screen. A Windows app from before
 *  the Minimise button leaves full screen instead (its title bar and the taskbar then show) until the next start. */
export const minimizeWindow = () => { const sh = window.rxposShell; if (sh?.minimize) sh.minimize(); else setFullScreen(false).catch(() => {}); };

/** The Windows app from 1.49.1: no Windows title bar at all, the top bar holds the window's buttons (like Serato) */
export const ownFrame = isElectron && !!(typeof window !== 'undefined' && (window as any).rxposShell?.ownFrame);

/** A page's name for the slim menu beside the till (1.46): long names lose their second part or a long word is
 *  shortened, so each fits on two short lines; the full name stays the link's text and its hover tip */
const SHORT: Record<string, string> = { Information: 'Info', Prescriptions: 'Scripts', Medicines: 'Medicines', Appointments: 'Bookings', Transactions: 'Payments' };
export function shortLabel(label: string) {
  if (label.length <= 14 && !label.split(' ').some((w) => w.length > 10)) return label;
  const first = label.split(/\s+(?:&|and|·|–|-)\s+/)[0];
  const words = (first.length <= 14 ? first : label).split(' ').map((w) => SHORT[w] || w);
  return words.join(' ').length <= 16 ? words.join(' ') : words.slice(0, 2).join(' ');
}

/** "Leave without saving?" on a pop-up form (1.46). Test robots are not asked (their scripts close forms with Escape),
 *  unless a test turns it on with rxpos-unsaved-guard=1, the same way as the shift questions (src/shiftstart.ts) */
export function unsavedGuard() {
  try { if (sessionStorage.getItem('rxpos-unsaved-guard') === '1' || localStorage.getItem('rxpos-unsaved-guard') === '1') return true; } catch { /* blocked */ }
  return !(typeof navigator !== 'undefined' && navigator.webdriver);
}
