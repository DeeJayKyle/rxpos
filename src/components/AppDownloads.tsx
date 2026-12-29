// Web sign-in: continue in the browser, or download the RxPOS Windows / Android app (src/appDownloads.ts).
// The browser version needs the internet the whole time and keeps nothing on the computer; the apps keep the
// pharmacy on the device and keep selling offline. Same account and data either way.
import { useState } from 'react';
import { Download, Globe, Monitor, Smartphone, Info, ChevronDown } from 'lucide-react';
import { deviceOf, downloadLinks, RELEASES_PAGE } from '../appDownloads.ts';

export default function AppDownloads() {
  const links = downloadLinks();
  const device = deviceOf(typeof navigator === 'undefined' ? '' : navigator.userAgent);
  // on a phone the two explanations fold behind "What's the difference?" so the download buttons come first
  const [more, setMore] = useState(() => typeof matchMedia === 'undefined' || !matchMedia('(max-width: 640px)').matches);
  const order = device === 'android' ? ['android', 'windows'] : ['windows', 'android'];
  const btn = (k: any) => {
    const l = links[k], mine = device === k;
    return (
      <a data-act="file" key={k} className={'btn block app-dl ' + (mine ? 'primary' : 'ghost')} href={l.url} rel="noreferrer" data-platform={k}>
        {k === 'windows' ? <Monitor size={16} /> : <Smartphone size={16} />}
        <span className="grow app-dl-label"><span>Download for {l.name}</span>
          <small>{[mine && 'this device', 'newest release'].filter(Boolean).join(' · ')}</small></span>
      </a>
    );
  };
  return (
    <section className="auth-card app-downloads" aria-labelledby="app-dl-title">
      <h2 id="app-dl-title" className="app-dl-title"><Download size={18} /> Browser or app?</h2>
      {!more && <button type="button" className="link-btn small app-dl-more" onClick={() => setMore(true)}>What's the difference? <ChevronDown size={14} aria-hidden="true" /></button>}
      {more && <div className="app-dl-choices">
        <div className="app-dl-choice">
          <strong><Globe size={15} /> Continue in the browser</strong>
          <span className="muted small">Nothing to install. Needs the internet the whole time and keeps nothing on this computer.</span>
        </div>
        <div className="app-dl-choice">
          <strong><Download size={15} /> Download the app</strong>
          <span className="muted small">For the counter: keeps selling when the internet drops, works with scanners and printers, and updates itself.</span>
        </div>
      </div>}
      {device === 'apple'
        ? <p className="small app-dl-note"><Info size={14} aria-hidden="true" /> There is no RxPOS app for iPhone, iPad or Mac yet: use the browser here, or the Windows or Android app on another device.</p>
        : null}
      <div className="stack app-dl-buttons">{order.map(btn)}</div>
      <p className="muted small app-dl-foot">
        Same account and data in the app: sign in with this email and password. Android may ask you to allow installing apps from your browser (the app is not from the Play Store).{' '}
        <a href={RELEASES_PAGE} target="_blank" rel="noreferrer">All downloads and release notes</a>
      </p>
    </section>
  );
}
