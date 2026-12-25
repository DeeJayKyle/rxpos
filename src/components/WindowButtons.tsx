// Minimise, Restore and Close for the Windows app, part of RxPOS's own top bar (the owner, 25 Dec 2026: "like Serato").
// From 1.49.1 the window has no title bar, so they always show and the top bar moves the window; an older install shows
// Minimise and Close in full screen only. Nothing in a browser or on Android.
import { useEffect, useState } from 'react';
import { Minus, X, Square, Copy } from 'lucide-react';
import { canFullScreen, isFullScreen, onFullScreen, isMainWindow, minimizeWindow, ownFrame } from '../screenfit.ts';

/** The main window asks first (src/components/ExitScreen.tsx); if that isn't there to answer, it just closes */
const closeWindow = () => { if (!isMainWindow() || window.dispatchEvent(new Event('rxpos-exit', { cancelable: true }))) { const sh = (window as any).rxposShell; if (sh?.closeWindow) sh.closeWindow(); else window.close(); } };

export function WindowButtons({ corner = false }: { corner?: boolean }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (ownFrame) document.documentElement.dataset.frame = 'own';
    if (!canFullScreen || (!ownFrame && !isMainWindow())) return undefined;
    isFullScreen().then(setFull).catch(() => {});
    return onFullScreen(setFull);
  }, []);
  useEffect(() => { if (full) document.documentElement.dataset.fullscreen = 'on'; else delete document.documentElement.dataset.fullscreen; }, [full]);
  if (!full && !ownFrame) return null;
  return (
    <div className={'window-buttons' + (corner ? ' corner' : '')}>
      <button type="button" title="Minimise (shows the taskbar)" aria-label="Minimise" onClick={minimizeWindow}><Minus size={17} /></button>
      {ownFrame && <button type="button" title={full ? 'Restore to a window (F11)' : 'Full screen (F11)'} aria-label={full ? 'Restore' : 'Full screen'} onClick={() => (window as any).rxposShell.toggleFull()}>{full ? <Copy size={15} className="flip" /> : <Square size={14} />}</button>}
      <button type="button" className="close" title="Close RxPOS" aria-label="Close RxPOS" onClick={closeWindow}><X size={18} /></button>
    </div>
  );
}
