// 1.46 connect early: the Windows and Android apps open their connection to the pharmacy's cloud (the name lookup and
// the secure handshake, the slowest part of a first request on a weak line) while the app is still starting, instead
// of when the first sync asks. Only the cloud's address is kept for this (rxpos-cloud-origin), never a key.
const KEY = 'rxpos-cloud-origin';
export function connectEarly() {
  try {
    const origin = localStorage.getItem(KEY);
    if (!origin || !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin) || origin === location.origin) return;
    for (const rel of ['dns-prefetch', 'preconnect']) {
      const l = document.createElement('link');
      l.rel = rel; l.href = origin; if (rel === 'preconnect') l.crossOrigin = 'anonymous';
      document.head.appendChild(l);
    }
  } catch { /* storage blocked */ }
}
/** remember the cloud's address (origin only) for the next start */
export function rememberCloud(url: string) {
  try { const o = new URL(url).origin; if (o.startsWith('https://') && localStorage.getItem(KEY) !== o) localStorage.setItem(KEY, o); } catch { /* no address yet */ }
}
connectEarly();
