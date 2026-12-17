// Window size and fit (1.46): open a page in a new window, and the Windows app's till full-screen mode.
import { isElectron } from './platform.ts';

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
export const onFullScreen = (fn: (on: boolean) => void) => window.rxposShell?.onFullscreen?.(fn);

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
