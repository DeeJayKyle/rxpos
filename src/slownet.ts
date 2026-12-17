// 1.46 slow-connection mode (This device → Slow connection: Automatic, On or Off). On a slow line (the phone's network
// says 2G, or the person turned on data saving) or when switched on, the app skips what can wait: the other pages'
// code is not fetched in the background (each page loads when opened), and medicine photos on the till and lists show
// their first letter instead of downloading. Sales, stock and sync are not changed.
import { deviceSettings } from './device.ts';

export function slowNet(): boolean {
  const pick = deviceSettings().slowNet;
  if (pick === 'on') return true;
  if (pick === 'off') return false;
  const c: any = typeof navigator !== 'undefined' ? (navigator as any).connection : null;
  return !!c && (c.saveData === true || /(^|-)2g$/.test(String(c.effectiveType || '')));
}
