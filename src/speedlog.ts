// 1.46 speed report (This device → Speed): how long this device took to open the app, and to open each page, kept for
// this session only (sessionStorage), so the owner can see whether a till is slow and compare devices. Nothing is sent.
const KEY = 'rxpos-speed';
type Log = { start?: number; pages: { to: string; ms: number }[] };
const read = (): Log => { try { return JSON.parse(sessionStorage.getItem(KEY) || '') || { pages: [] }; } catch { return { pages: [] }; } };
const write = (l: Log) => { try { sessionStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage blocked */ } };

/** the app's first screen is ready: the time since the window began loading */
export function markStart() {
  const l = read();
  if (l.start == null) { l.start = Math.round(performance.now()); write(l); }
}
let opening: { to: string; at: number } | null = null;
/** a page is being opened (the address changed) */
export function pageOpening(to: string) { opening = { to, at: performance.now() }; }
/** the page has drawn: two frames after its content is in place */
export function pageShown(to: string) {
  const o = opening;
  if (!o || o.to !== to) return;
  opening = null;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const l = read();
    l.pages = [...l.pages, { to, ms: Math.round(performance.now() - o.at) }].slice(-40);
    write(l);
  }));
}
export function speedReport() {
  const l = read();
  const ms = l.pages.map((p) => p.ms).sort((a, b) => a - b);
  const median = ms.length ? ms[Math.floor(ms.length / 2)] : null;
  const slowest = l.pages.reduce((a: any, p) => (!a || p.ms > a.ms ? p : a), null);
  const c: any = (navigator as any).connection;
  return { start: l.start ?? null, pages: l.pages.length, median, slowest, net: c ? { type: c.effectiveType || '', down: c.downlink ?? null, rtt: c.rtt ?? null, saveData: !!c.saveData } : null };
}
