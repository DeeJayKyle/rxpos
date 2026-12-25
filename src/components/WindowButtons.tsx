// Minimise and Close for the Windows app in full screen, which has no title bar (the owner, 25 Dec 2026). In the top bar,
// and in the corner of the sign-in page. Nothing in a window with a title bar, a browser or on Android.
import { useEffect, useState } from 'react';
import { Minus, X } from 'lucide-react';
import { canFullScreen, isFullScreen, onFullScreen, isMainWindow, minimizeWindow } from '../screenfit.ts';

export function WindowButtons({ corner = false }: { corner?: boolean }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!canFullScreen || !isMainWindow()) return undefined;
    isFullScreen().then(setFull).catch(() => {});
    return onFullScreen(setFull);
  }, []);
  useEffect(() => { if (full) document.documentElement.dataset.fullscreen = 'on'; else delete document.documentElement.dataset.fullscreen; }, [full]);
  if (!full) return null;
  return (
    <div className={'window-buttons' + (corner ? ' corner' : '')}>
      <button type="button" className="icon-btn" title="Minimise (shows the taskbar)" aria-label="Minimise" onClick={minimizeWindow}><Minus size={18} /></button>
      <button type="button" className="icon-btn close" title="Close RxPOS" aria-label="Close RxPOS" onClick={() => window.close()}><X size={18} /></button>
    </div>
  );
}
