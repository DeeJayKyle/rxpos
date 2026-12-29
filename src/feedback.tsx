// App-wide toasts and confirmation dialogs (replace the browser's alert/confirm/prompt, which look dated
// and block the page). Call toast()/ask()/askText() from anywhere; <FeedbackHost/> renders them.
import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { PasswordInput } from './password.tsx';
import { useFocusTrap } from './focustrap.ts';

let listener: any = null;
let seq = 0;
const emit = (ev: any) => listener?.(ev);

/** toast('Saved'), toast('Out of stock', 'error'), tone: success | error | warn | info;
 *  { action: { label: 'Undo', run } } adds a button (and keeps the toast 6 s);
 *  { sync: true }: a save, done on this device at once: a small dot while it goes to the cloud, a tick when the cloud
 *  has it (UI batch 3, D4) */
export function toast(message: any, tone = 'success', { action, sync, done }: Record<string, any> = {}) {
  emit({ type: 'toast', item: { id: ++seq, message, tone, action, sync, done } });
}
/** 1.46: { done } runs once when a toast with an action goes without its action being used (timed out, dismissed or
 *  pushed out by newer toasts): "Deleted · Undo" deletes for good only then */
const finish = (t: any) => { if (t && !t.acted && !t.finished) { t.finished = true; try { t.done?.(); } catch { /* the caller's own */ } } };

/** D4: the cloud's side of a save: a dot while it is on its way, a tick once the cloud has everything */
export function SyncMark() {
  const [st, setSt] = useState('pending');
  useEffect(() => {
    const on = (e: any) => { const d = e.detail || {}; if (d.state === 'off') setSt('off'); else if (d.state === 'ok' && !d.pending) setSt('done'); };
    window.addEventListener('rxpos-sync', on);
    // a device not linked to a cloud keeps everything here: nothing to wait for
    const t = setTimeout(() => setSt((x) => (x === 'pending' && !navigator.onLine ? 'offline' : x)), 4000);
    return () => { window.removeEventListener('rxpos-sync', on); clearTimeout(t); };
  }, []);
  if (st === 'off') return null;
  if (st === 'done') return <span className="sync-mark done" role="img" aria-label="In the cloud" title="In the cloud"><CheckCircle2 size={14} /></span>;
  return <span className="sync-mark pending" role="img" aria-label={st === 'offline' ? 'Saved here; it goes to the cloud when the internet is back' : 'Going to the cloud'} title={st === 'offline' ? 'Saved here; it goes to the cloud when the internet is back' : 'Going to the cloud'} />;
}

/** await ask({ title, message, effects, confirmText, cancelText, altText, danger, focusCancel }) → true/false, or 'alt'
 *  when altText is given and its button pressed (a third choice). effects: what
 *  will happen, as a list (D10). focusCancel: Cancel has the
 *  focus (as with danger), so an Enter typed or scanned by habit does not confirm. */
export function ask(opts: any): Promise<any> {
  return new Promise((resolve) => emit({ type: 'dialog', item: { ...(typeof opts === 'string' ? { message: opts } : opts), id: ++seq, resolve } }));
}

/** await askText({ title, message, type: 'password', minLength }) → string or null */
export function askText(opts: any): Promise<any> {
  return new Promise((resolve) => emit({ type: 'dialog', item: { ...opts, input: true, id: ++seq, resolve } }));
}

const ICONS: Record<string, any> = { success: CheckCircle2, error: XCircle, warn: AlertTriangle, info: Info };

/** One toast. Success/info fade on their own; errors and warnings stay until dismissed and announce as alerts.
 *  The auto-dismiss timer pauses while the pointer is over the toast or it has keyboard focus. */
function Toast({ t, onClose }: any) {
  const Icon = ICONS[t.tone] || Info;
  const sticky = t.tone === 'error' || t.tone === 'warn';
  const paused = useRef(false);
  useEffect(() => {
    if (sticky) return undefined;
    let id: any;
    const arm = () => { id = setTimeout(() => { if (paused.current) arm(); else onClose(); }, t.action ? 6000 : 3500); };
    arm();
    return () => clearTimeout(id);
  }, [sticky]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={'toast ' + t.tone + (sticky ? ' sticky' : '')} role={sticky ? 'alert' : 'status'} aria-live={sticky ? 'assertive' : 'polite'}
      tabIndex={0} style={{ '--toast-ms': (t.action ? 6000 : 3500) + 'ms' } as any}
      onMouseEnter={() => { paused.current = true; }} onMouseLeave={() => { paused.current = false; }}
      onFocus={() => { paused.current = true; }} onBlur={() => { paused.current = false; }}>
      <Icon size={18} /><span>{t.message}{t.sync && <SyncMark />}</span>
      {t.action && <button data-act="plain" type="button" className="btn sm toast-action" onClick={() => { t.acted = true; t.action.run(); onClose(); }}>{t.action.label}</button>}
      <button className="icon-btn" aria-label="Dismiss" onClick={onClose}><X size={16} /></button>
    </div>
  );
}

export function FeedbackHost() {
  const [toasts, setToasts] = useState<any>([]);
  const [dialog, setDialog] = useState<any>(null);
  const [value, setValue] = useState('');
  const inputRef = useRef<any>();

  useEffect(() => {
    listener = (ev: any) => {
      if (ev.type === 'toast') {
        setToasts((t: any) => { t.slice(0, -3).forEach(finish); return [...t.slice(-3), ev.item]; }); // each toast dismisses itself (errors/warnings stay; see Toast)
      } else {
        setValue(ev.item?.defaultValue ?? '');
        setDialog(ev.item);
      }
    };
    return () => { listener = null; };
  }, []);

  useEffect(() => { if (dialog?.input) setTimeout(() => inputRef.current?.focus(), 30); }, [dialog]);

  const close = (result: any) => { dialog.resolve(result); setDialog(null); };
  const tooShort = dialog?.input && value.length < (dialog.minLength ?? 1); // minLength: 0 allows an empty answer

  return (
    <>
      <div className="toasts">
        {toasts.map((t: any) => <Toast key={t.id} t={t} onClose={() => { finish(t); setToasts((x: any) => x.filter((y: any) => y.id !== t.id)); }} />)}
      </div>
      {dialog && <Dialog key={dialog.id} dialog={dialog} value={value} setValue={setValue} inputRef={inputRef} tooShort={tooShort} close={close} />}
    </>
  );
}

/** The confirm / text box, as a dialog of its own so its focus trap starts and ends with it */
function Dialog({ dialog, value, setValue, inputRef, tooShort, close }: any) {
  const ref = useRef<any>(null);
  const titleId = useId(), msgId = useId();
  const cancel = () => close(dialog.input ? null : false);
  useFocusTrap(ref, cancel);
  const cancelFirst = (dialog.danger || dialog.focusCancel) && !dialog.input;
  return (
        <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
          <form ref={ref} tabIndex={-1} className="modal dialog" role={dialog.danger ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby={titleId} aria-describedby={dialog.message ? msgId : undefined}
            onSubmit={(e) => { e.preventDefault(); if (!tooShort) close(dialog.input ? value : true); }}>
            <div className={'dialog-icon ' + (dialog.danger ? 'danger' : 'info')}>{dialog.danger ? <AlertTriangle size={22} /> : <Info size={22} />}</div>
            <h3 id={titleId}>{dialog.title || (dialog.danger ? 'Are you sure?' : 'Please confirm')}</h3>
            {dialog.message && <p className="muted pre-line" id={msgId}>{dialog.message}</p>}
            {/* D10: what a danger dialog will do, in counts ("3 batches and their history") */}
            {dialog.effects?.length > 0 && <ul className="dialog-effects">{dialog.effects.filter(Boolean).map((x: any) => <li key={x}>{x}</li>)}</ul>}
            {dialog.input && (dialog.type === 'password'
              ? <PasswordInput ref={inputRef} value={value} onChange={(e: any) => setValue(e.target.value)} placeholder={dialog.placeholder} />
              : <input ref={inputRef} type={dialog.type || 'text'} value={value} onChange={(e) => setValue(e.target.value)} placeholder={dialog.placeholder} maxLength={dialog.maxLength} />)}
            {dialog.input && dialog.minLength && <small className="muted">At least {dialog.minLength} characters</small>}
            <div className="form-actions">
              <button data-act="plain" type="button" className="btn ghost" autoFocus={cancelFirst} onClick={cancel}>{dialog.cancelText || 'Cancel'}</button>
              {dialog.altText && <button data-act="plain" type="button" className="btn ghost dialog-alt" onClick={() => close('alt')}>{dialog.altText}</button>}
              <button data-act={dialog.danger ? 'stop' : 'add'} className={'btn ' + (dialog.danger ? 'danger-solid' : 'primary')} disabled={tooShort} autoFocus={!cancelFirst && !dialog.input}>{dialog.confirmText || 'Confirm'}</button>
            </div>
          </form>
        </div>
  );
}
