// Small shared pieces for every page: money and date formats, the signed-in session, buttons, tables, dialogs, toasts.
// Status is always said in words as well as colour (brief §8, WCAG 2.2 AA).
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { Result } from '../app/api.ts';

export type SessionInfo = Extract<Result<'session'>, { signedIn: true }>;
export const SessionCtx = createContext<SessionInfo | null>(null);
export function useSession(): SessionInfo {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('No session');
  return s;
}
export const useCan = () => {
  const s = useSession();
  return (...perms: string[]) => s.user.roleId === 'admin' || perms.some((p) => (s.user.permissions as readonly string[]).includes(p));
};

/** Money as the pharmacy shows it (its own locale, not the device's, as in the live app) */
export function money(n: number, decimals = 0, currency = '') {
  const s = new Intl.NumberFormat('en-UG', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  return currency ? `${currency} ${s}` : s;
}
export const useMoney = () => {
  const s = useSession();
  return (n: number, withCurrency = false) => money(n, s.decimals, withCurrency ? s.currency : '');
};
export const qty = (n: number) => new Intl.NumberFormat('en-UG', { maximumFractionDigits: 3 }).format(n);
export const dateText = (iso: string) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' }) : '');
export const timeText = (iso: string) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }) : '');
export const dateTimeText = (iso: string) => `${dateText(iso)} ${timeText(iso)}`;

export function PageHead({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{lead && <p className="lead">{lead}</p>}</div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}

const LEVEL: Record<string, [string, string]> = {
  expired: ['danger', 'Expired'], short: ['warn', 'Under 3 months'], soon: ['info', '3–6 months'], ok: ['ok', 'Over 6 months'], '': ['plain', 'No date'],
};
export const ExpiryBadge = ({ level, date }: { level: string; date?: string }) => {
  const [tone, words] = LEVEL[level] ?? LEVEL['']!;
  return <span className={`badge ${tone}`} title={words}>{date ? dateText(date) : words}{date && <span className="sr"> ({words})</span>}</span>;
};
export const Badge = ({ tone = 'plain', children }: { tone?: 'ok' | 'warn' | 'danger' | 'info' | 'plain'; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;

export function Notice({ tone, children }: { tone: 'ok' | 'warn' | 'danger' | 'info'; children: ReactNode }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  return <div className={`notice ${tone}`} role={tone === 'danger' ? 'alert' : 'status'}><Icon size={16} aria-hidden /> <div>{children}</div></div>;
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <p className="muted" role="status">{what}…</p>;
}

/** A dialog that keeps focus inside and closes on Escape */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  // showModal() focuses the first control (the close button). The control React already focused (autoFocus), or the one
  // marked data-autofocus, gets it back: a scanner's Enter must land where the dialog means it to.
  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    const was = document.activeElement as HTMLElement | null;
    d.showModal();
    const want = d.querySelector<HTMLElement>("[data-autofocus]") ?? (was && d.contains(was) ? was : null);
    want?.focus();
  }, []);
  return (
    <dialog ref={ref} className={'dlg' + (wide ? ' wide' : '')} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-labelledby="dlg-title">
      <div className="dlg-head"><h2 id="dlg-title">{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <div className="dlg-body">{children}</div>
    </dialog>
  );
}

// ---------------------------------------------------------------- toasts
export type ToastAction = { label: string; run: () => void };
type Toast = { id: number; tone: 'ok' | 'danger' | 'warn' | 'info'; text: string; action?: ToastAction };
const ToastCtx = createContext<(tone: Toast['tone'], text: string, action?: ToastAction) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = (tone: Toast['tone'], text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, tone, text, ...(action ? { action } : {}) }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === 'danger' || action ? 8000 : 4000);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{list.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>{t.text}
          {t.action && <button className="ghost sm toast-act" onClick={() => { t.action!.run(); setList((l) => l.filter((x) => x.id !== t.id)); }}>{t.action.label}</button>}
        </div>
      ))}</div>
    </ToastCtx.Provider>
  );
}

/** Run a command and say what happened */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(f: () => Promise<T>, ok?: (r: T) => string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await f();
      if (ok) toast('ok', ok(r));
      return r;
    } catch (e) {
      toast('danger', `Not saved: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    } finally { setBusy(false); }
  };
  return { run, busy };
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="empty-row">{children}</div>;

/**
 * The live app's ask/askText (src/feedback.jsx) as a hook: a question in a dialog that answers a promise. `focusCancel`
 * puts the focus on Cancel, so an Enter from a barcode scanner never confirms a question nobody read.
 */
type AskOpts = { title: string; message: string; confirmText: string; danger?: boolean; focusCancel?: boolean; minLength?: number };
export function useAsk() {
  const [q, setQ] = useState<(AskOpts & { text: boolean; done: (v: string | boolean | null) => void }) | null>(null);
  const [val, setVal] = useState('');
  const ask = (o: AskOpts) => new Promise<boolean>((res) => setQ({ ...o, text: false, done: (v) => res(!!v) }));
  const askText = (o: AskOpts) => new Promise<string | null>((res) => { setVal(''); setQ({ ...o, text: true, done: (v) => res(typeof v === 'string' ? v : null) }); });
  const close = (v: string | boolean | null) => { const d = q?.done; setQ(null); d?.(v); };
  const ok = !q?.text || val.trim().length >= (q.minLength ?? 1);
  const node = q && (
    <Dialog title={q.title} onClose={() => close(null)}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) close(q.text ? val.trim() : true); }}>
        <p style={{ whiteSpace: 'pre-line' }}>{q.message}</p>
        {q.text && <label className="field"><span>Reason</span><input data-autofocus="" value={val} onChange={(e) => setVal(e.target.value)} minLength={q.minLength} required /></label>}
        <div className="row-end">
          <button type="button" className="ghost" onClick={() => close(null)} data-autofocus={!q.text && q.focusCancel ? "" : undefined}>Cancel</button>
          <button className={q.danger ? 'primary danger' : 'primary'} disabled={!ok} data-autofocus={!q.text && !q.focusCancel ? "" : undefined}>{q.confirmText}</button>
        </div>
      </form>
    </Dialog>
  );
  return { ask, askText, node };
}
