import { startWebPolicy } from './webpolicy.ts';
import { openFullScreen } from './screenfit.ts';
import { startEscape } from './escape.ts';
import { startHoverTips } from './hovertips.ts';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './connectearly.ts'; // 1.46: the connection to the cloud opens while the app starts
import './font.ts'; // 1.46: Inter in Latin and Latin Extended only (src/font.ts)
import App from './App.tsx';
import CustomerDisplay from './components/CustomerDisplay.tsx';
import { StoreProvider } from './store.tsx';
import { FeedbackHost } from './feedback.tsx';
import { idbGet, idbKeys } from './idb.ts';
import './styles.css';
import './styles/rxpos-nextgen.css';
import './styles/themes-ref.css';
import './styles/dashboard.css';
import './styles/settings.css';
import './styles/clean.css';
import './styles/compact.css';
import './styles/linecolors.css';
import './styles/pagecolors.css';
import './styles/kits.css';
import './styles/tables.css';
import './styles/forms.css';
import './styles/pages-f.css';
import './styles/duotone.css'; // every page in its theme's two colours
import './styles/glossy.css'; // the glossy dashboard (every theme since 1.15.0)
import './styles/cleanup.css'; // the 1.16.0 clean-up
import './styles/behaviour.css'; // last: the 1.17.0 gradient choices, then the 1.18.0 behaviours
import './styles/system.css'; // 1.22.0: one style for buttons, spacing and tables (last)
import './styles/dock.css'; // 1.34: the bottom bar as a floating macOS-style Dock on computers
import './styles/clinic.css'; // 1.37: Clinic, the rebuild's look (surface style, the default)
import './styles/touch.css'; // 1.42: 44 px tap targets on touch screens
import './styles/pro.css'; // 15 Dec 2026: the RxPos Pro style (This device → Look)
import './styles/calm.css'; // 1.46: calm or bold dashboard tiles (This device → Look)
import './styles/sidetone.css'; // 1.46: the side menu light or dark on this device, after every style
import { applyTheme, startupTheme, savedAccent } from './themes.ts';
import { applyStyle, savedStyle } from './surface.ts';
import { applyBehaviour } from './behaviour.ts';
import { applyLevel, savedLevel } from './vivid.ts';
import { applyGradient } from './gradients.ts';
import { isAndroid, isNative, isTouch } from './platform.ts';
// E4: a touch screen gets bigger targets (src/styles/forms.css :root[data-touch])
if (isTouch) document.documentElement.dataset.touch = '';
// 1.42 (review item 4): the mouse wheel over a number box being typed in scrolls the page instead of changing the
// number (a quantity or price changed by accident on a PC)
document.addEventListener('wheel', (e) => { const t = e.target; if (t instanceof HTMLInputElement && t.type === 'number' && t === document.activeElement) t.blur(); }, { passive: true });
// E8: the opening screen shows this pharmacy's logo and name once this device has seen them (kept by the app below)
try {
  const sp = JSON.parse(localStorage.getItem('rxpos-splash') || 'null');
  const el = document.getElementById('splash');
  if (sp && el && !el.querySelector('.splash-pharmacy')) {
    const box = document.createElement('div'); box.className = 'splash-pharmacy';
    if (sp.logo && /^https?:/.test(sp.logo)) { const im = document.createElement('img'); im.src = sp.logo; im.alt = ''; box.appendChild(im); }
    if (sp.name) { const n = document.createElement('span'); n.textContent = sp.name; box.appendChild(n); }
    el.appendChild(box);
  }
} catch { /* storage blocked: the RxPOS mark alone */ }
import { startUpdates } from './update.ts';
import { startDevice } from './device.ts';
import { startCrashReports, reportError, flush } from './crash.ts';

// The web version is online only and keeps nothing on the computer (src/webpolicy.ts); runs before anything reads storage
startWebPolicy();
startHoverTips(); // every control says what it does on mouse hover (src/hovertips.ts)

// Pharmacy web addresses are /<pharmacy> with no trailing slash; drop a stray one for a clean URL.
// (Kept here rather than as an inline <script> in index.html so the web Content-Security-Policy can forbid inline scripts.)
// (not /classic/: the classic app's own folder on rxposug.com, where the slash belongs)
if (!isAndroid && typeof location !== 'undefined' && /^\/[a-z0-9-]+\/+$/.test(location.pathname) && location.pathname !== '/classic/') {
  location.replace(location.pathname.replace(/\/+$/, '') + location.search + location.hash);
}

// The Android app draws its own pull-to-refresh (src/refresh.tsx)
if (isAndroid) document.documentElement.classList.add('is-android');

// Apply the saved theme and surface style before first paint (no flash)
applyTheme(startupTheme(), savedAccent());
applyStyle(savedStyle());
applyLevel(savedLevel());
applyGradient();
applyBehaviour();

class ErrorBoundary extends React.Component<any, any> {
  override state: any = { error: null };
  static getDerivedStateFromError(error: any) { return { error }; }
  override componentDidCatch(error: any, info: any) { console.error(error, info); reportError(error, { kind: 'crash', componentStack: info?.componentStack }); document.getElementById('splash')?.remove(); /* never hide the recovery screen */ }
  async exportData() {
    // Last-resort rescue: download whatever is stored on this device
    const data: Record<string, any> = {};
    for (const k of await idbKeys().catch(() => [])) if (String(k).startsWith('t:')) data[k.slice(2)] = await idbGet(k).catch(() => null);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = 'rxpos-rescue.json';
    a.click();
  }
  override render() {
    if (!this.state.error) return this.props.children;
    // E10: said plainly, with the three ways on: try again, the dashboard, send the report (the crash report already
    // went when it happened; Send report sends it again with the page it happened on)
    const again = () => this.setState({ error: null, sent: false });
    return (
      <div className="crash" role="alert">
        <div className="crash-card">
          <h1>Something went wrong on this page</h1>
          <p>Nothing you saved is lost: your sales and stock are kept on this device. Try the page again, or go back to the dashboard.</p>
          <div className="row gap wrap">
            <button className="btn primary" onClick={again}>Try again</button>
            <button className="btn ghost" onClick={() => { location.hash = '#/'; again(); }}>Go to the dashboard</button>
            <button className="btn ghost" disabled={this.state.sent} onClick={() => { reportError(this.state.error, { kind: 'crash', page: location.hash, sentByUser: true }); flush().catch(() => {}); this.setState({ sent: true }); }}>{this.state.sent ? 'Report sent, thank you' : 'Send report'}</button>
          </div>
          <details className="crash-more"><summary>Details for support</summary>
            <pre>{String(this.state.error?.message || this.state.error)}</pre>
            <button className="btn ghost sm" onClick={() => this.exportData()}>Download my data</button>
            <button className="btn ghost sm" onClick={() => location.reload()}>Reload RxPOS</button>
          </details>
        </div>
      </div>
    );
  }
}

// the customer display (a second window facing the client, opened from the till): it only listens to the till
const customerDisplay = typeof location !== 'undefined' && location.hash.startsWith('#/display');
if (!customerDisplay) openFullScreen(); // the Windows app always opens in full screen
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {customerDisplay ? <CustomerDisplay /> : <>
        <StoreProvider>
          <App />
        </StoreProvider>
        <FeedbackHost />
      </>}
    </ErrorBoundary>
  </React.StrictMode>
);

// Self-updates start with the app (also on the sign-in screen): the new build reports that it started, so the
// Windows and Android updaters keep it instead of rolling back
if (!customerDisplay) {
  startUpdates();
  startDevice(); // this device's layout, text size, rotation and tray (src/device.ts)
  startEscape(); // 1.46: Escape closes any open menu or panel too (src/escape.ts)
  startCrashReports(); // private error reports to the pharmacy's own cloud (src/crash.ts)
}

// The Windows and Android apps keep the pharmacy for offline work: ask the system not to evict it when space is low.
// (The web version is online only: no offline service worker, nothing stored; see src/webpolicy.ts.)
if (isNative) navigator.storage?.persist?.().catch(() => {});
