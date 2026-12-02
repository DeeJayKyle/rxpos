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
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={'dlg' + (wide ? ' wide' : '')} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-labelledby="dlg-title">
      <div className="dlg-head"><h2 id="dlg-title">{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <div className="dlg-body">{children}</div>
    </dialog>
  );
}

// ---------------------------------------------------------------- toasts
type Toast = { id: number; tone: 'ok' | 'danger' | 'warn'; text: string };
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = (tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, tone, text }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === 'danger' ? 8000 : 4000);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}</div>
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
