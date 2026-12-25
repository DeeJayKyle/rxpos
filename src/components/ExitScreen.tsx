// "Exit – are you sure?" for the Windows app (the owner, 25 Dec 2026: "like Serato"): closing RxPOS asks first, then
// backs up (sends what this PC still holds to the cloud, the ordinary sync) with a real progress bar, then closes.
// Records are already saved on the PC, so no internet never traps anyone here: they go up at the next start.
import { useEffect, useRef, useState } from 'react';
import { useStore, useSyncState } from '../store.tsx';
import { storage } from '../storage.ts';
import { deviceSettings } from '../device.ts';
import '../styles/exit.css';

const GIVE_UP = 20000; // the cloud took nothing new for this long: close anyway, the records are safe on the PC
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const records = (n: number) => `${n.toLocaleString()} record${n === 1 ? '' : 's'}`;

export default function ExitScreen() {
  const { syncNow, syncCfg } = useStore();
  const { pending } = useSyncState();
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState<number | null>(null); // null: still asking
  const [end, setEnd] = useState('');
  const [kept, setKept] = useState(false); // some records stay on the PC for now: no full bar, they were not sent
  const run = useRef(0); // No (or a new question) stops a backup's exit
  const no = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const shell = (window as any).rxposShell;

  useEffect(() => {
    const ask = () => { shell?.exitAsked?.(); setOpen((was) => { if (!was) { run.current++; setTotal(null); setEnd(''); } return true; }); };
    const onButton = (e: Event) => { e.preventDefault(); ask(); };
    window.addEventListener('rxpos-exit', onButton);
    shell?.onAskExit?.(ask); // Alt+F4, or Close on the taskbar
    return () => window.removeEventListener('rxpos-exit', onButton);
  }, [shell]);
  // on No: a barcode scanner's Enter must not close the till
  useEffect(() => { if (open) no.current?.focus(); }, [open]);

  if (!open) return null;
  const cancel = () => { run.current++; setOpen(false); };
  const leave = () => { if (shell?.exit) shell.exit(); else window.close(); };
  const yes = async () => {
    const mine = ++run.current, on = () => run.current === mine;
    let left = await storage().count().catch(() => 0);
    if (!on()) return;
    setTotal(left); setEnd(''); setKept(false);
    let moved = Date.now();
    while (left && syncCfg?.key && navigator.onLine && on() && Date.now() - moved < GIVE_UP) {
      await Promise.race([Promise.resolve(syncNow()).catch(() => {}), pause(1000)]);
      const n = await storage().count().catch(() => left);
      if (n < left) moved = Date.now(); else if (n) await pause(500);
      left = n;
    }
    if (!on()) return;
    setKept(left > 0);
    setEnd(left ? `${records(left)} saved on this PC, to go to the cloud the next time RxPOS opens online.` : 'Everything is backed up.');
    await pause(left ? 3000 : 700);
    if (on()) leave();
  };
  const busy = total !== null;
  const done = !busy ? 0 : end || !total ? 100 : Math.max(4, Math.round((1 - Math.min(pending, total) / total) * 100));
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    if (e.key === 'Tab') { // stay inside
      const all = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault(); all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    }
  };
  return (
    <div className="exit-screen" role="dialog" aria-modal="true" aria-labelledby="exit-title" ref={box} onKeyDown={keys}>
      <div className="exit-box">
        <h2 id="exit-title">Exit – are you sure?</h2>
        {!busy && document.body.dataset.saleOpen === '1' && <p className="exit-warn">A sale is still open and has not been charged.</p>}
        <div className="exit-buttons">
          <button type="button" className="exit-yes" disabled={busy} onClick={yes}>Yes</button>
          <button type="button" className="exit-no" ref={no} onClick={cancel}>No</button>
        </div>
        <div className="exit-backup" aria-live="polite">
          {busy && <><p>{end || (total ? 'Backing up, please wait…' : 'Checking…')}</p>
            {!kept && <div className="exit-bar" role="progressbar" aria-label="Backing up" aria-valuemin={0} aria-valuemax={100} aria-valuenow={done}><i style={{ width: done + '%' }} /></div>}</>}
          {!busy && shell?.hideToTray && deviceSettings().tray && <button type="button" className="exit-tray" onClick={() => { cancel(); shell.hideToTray(); }}>Keep running in the background for messages and calls</button>}
        </div>
      </div>
    </div>
  );
}
