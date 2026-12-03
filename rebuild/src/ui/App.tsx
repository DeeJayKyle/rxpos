// The rebuild's application shell: sign-in, the menu by permission, status always in sight, themes, keyboard keys,
// and the pages. The data lives in the data worker (app/worker.ts); this preview runs the fictional demo pharmacy.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Building2, CircleUser, CloudOff, Menu, X, HardDriveDownload, Moon, Sun, Construction, LogOut, Pill, GraduationCap,
} from 'lucide-react';
import type { Role } from '../domain/permissions.ts';
import { visibleNav, allNavItems, type NavItem } from './nav.ts';
import { apply, resolve, PICKABLE, GROUPS, DEFAULT } from './theme.ts';
import { system, useQuery } from '../app/client.ts';
import { DEMO_APPROVER_PIN } from '../app/demo-facts.ts';
import { SessionCtx, ToastHost, Notice, type SessionInfo } from './kit.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { POS } from './pages/POS.tsx';
import { Sales } from './pages/Sales.tsx';
import { Proformas } from './pages/Proformas.tsx';
import { AddStock, Expiry, Inventory, StockCard, StockCount } from './pages/Stock.tsx';
import { Balances, Medicines, QuickEdit, Reorder, Settings } from './pages/Extra.tsx';
import { Audit, Customers, Device, Expenses, Purchases, Reports, Shifts, Suppliers } from './pages/More.tsx';

const useHashPath = () => {
  const read = () => decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const [path, setPath] = useState(read);
  useEffect(() => { const on = () => setPath(read()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return [path, (p: string) => { location.hash = p; }] as const;
};
const saved = (k: string, d: string) => { try { return localStorage.getItem('rxnext-' + k) ?? d; } catch { return d; } };
const save = (k: string, v: string) => { try { localStorage.setItem('rxnext-' + k, v); } catch { /* blocked: per-session only */ } };

export function App() {
  const [boot, setBoot] = useState<{ durable: boolean } | { error: string } | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [themeId, setThemeId] = useState(() => saved('theme', DEFAULT.light));
  const [mode, setMode] = useState<'light' | 'dark'>(() => (saved('mode', 'light') === 'dark' ? 'dark' : 'light'));
  useEffect(() => { apply(resolve(themeId, mode)); save('theme', themeId); save('mode', mode); }, [themeId, mode]);
  const start = () => { setBoot(null); system.boot('demo').then((b) => setBoot(b), (e: Error) => setBoot({ error: e.message })); };
  useEffect(start, []);
  const theme = { themeId, setThemeId, mode, setMode };

  let body: ReactNode;
  if (!boot) body = <div className="splash" role="status"><span className="logo" aria-hidden>Rx</span> Opening the pharmacy on this device…</div>;
  else if ('error' in boot) body = <div className="splash"><Notice tone="danger">The database could not be opened: {boot.error}</Notice></div>;
  else if (!session) body = <SignIn onIn={setSession} />;
  else body = (
    <SessionCtx.Provider value={session}>
      <Shell session={session} durable={boot.durable} theme={theme} onSession={setSession}
        onOut={() => { void system.signOut(); setSession(null); }}
        onReset={() => { void system.resetDemo().then(() => { setSession(null); start(); }); }} />
    </SessionCtx.Provider>
  );
  return <ToastHost>{body}</ToastHost>;
}

function SignIn({ onIn }: { onIn: (s: SessionInfo) => void }) {
  const { data: staff } = useQuery('staff');
  const { data: info } = useQuery('session');
  const [err, setErr] = useState('');
  const go = (id: string) => system.signIn(id).then((s) => { if (s.signedIn) onIn(s); }, (e: Error) => setErr(e.message));
  return (
    <main className="signin" id="main">
      <div className="card">
        <div className="brand dark"><span className="logo" aria-hidden>Rx</span> RxPOS <small>rebuild preview</small></div>
        <h1>{info?.pharmacy ?? '…'}</h1>
        <p className="lead">A fictional demo pharmacy: every name, medicine and sale is made up. Choose who you are to see the app as that person. A manager's PIN in the demo, to approve a large refund: {DEMO_APPROVER_PIN}.</p>
        <ul className="staff">
          {staff?.map((p) => (
            <li key={p.id}><button onClick={() => void go(p.id)}><CircleUser size={22} aria-hidden /><span><b>{p.name}</b><small>{p.roleName}</small></span></button></li>
          ))}
        </ul>
        {err && <Notice tone="danger">{err}</Notice>}
        <Notice tone="info">Signing in to a real pharmacy is switched off in this preview: it is never connected to a live pharmacy’s data. Password and PIN sign-in are built and tested (offline unlock) and come with the cloud connection.</Notice>
      </div>
    </main>
  );
}

type Theme = { themeId: string; setThemeId: (v: string) => void; mode: 'light' | 'dark'; setMode: (m: 'light' | 'dark') => void };

function Shell({ session, durable, theme, onSession, onOut, onReset }: { session: SessionInfo; durable: boolean; theme: Theme; onSession: (s: SessionInfo) => void; onOut: () => void; onReset: () => void }) {
  const [full, go] = useHashPath();
  const [path, query = ''] = full.split('?');
  const params = new URLSearchParams(query);
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: st } = useQuery('status');
  const role: Role = useMemo(() => ({ id: session.user.roleId, name: session.user.roleName, builtIn: true, permissions: session.user.permissions as Role['permissions'] }), [session]);
  const nav = useMemo(() => visibleNav(role), [role]);
  const flat = nav.flatMap((g) => g.items);
  const current: NavItem | undefined = allNavItems().find((i) => i.path === path);
  const allowed = flat.some((i) => i.path === path);

  useEffect(() => { setMenuOpen(false); }, [full]);
  // function keys as in the live app (F2 sale, F3 wholesale, F4 add stock, F6 sales, F7 inventory)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const hit = flat.find((i) => i.key === e.key);
      if (hit) { e.preventDefault(); go(hit.path); }
      if (e.key === 'Escape') setMenuOpen(false);
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [flat, go]);

  let page: ReactNode;
  if (!current) page = <Missing />;
  else if (!allowed) page = <NotAllowed label={current.label} />;
  else switch (current.path) {
    case '/': page = <Dashboard go={go} />; break;
    case '/pos': page = <POS key="retail" {...(params.get('proforma') ? { proformaId: params.get('proforma')! } : {})} />; break;
    case '/pos/wholesale': page = <POS key="wholesale" wholesale {...(params.get('proforma') ? { proformaId: params.get('proforma')! } : {})} />; break;
    case '/proformas': page = <Proformas go={go} />; break;
    case '/sales': page = <Sales {...(params.get('id') ? { openId: params.get('id')! } : {})} />; break;
    case '/inventory': page = <Inventory go={go} />; break;
    case '/medicines': page = <Medicines />; break;
    case '/quick-edit': page = <QuickEdit />; break;
    case '/reorder': page = <Reorder />; break;
    case '/debtors': page = <Balances key="c" kind="customer" />; break;
    case '/creditors': page = <Balances key="s" kind="supplier" />; break;
    case '/settings': page = <Settings />; break;
    case '/stock-card': page = <StockCard go={go} {...(params.get('id') ? { id: params.get('id')! } : {})} />; break;
    case '/add-stock': page = <AddStock />; break;
    case '/expiry': page = <Expiry />; break;
    case '/stock-count': page = <StockCount />; break;
    case '/purchases': page = <Purchases />; break;
    case '/customers': page = <Customers />; break;
    case '/suppliers': page = <Suppliers />; break;
    case '/expenses': page = <Expenses />; break;
    case '/shifts': page = <Shifts />; break;
    case '/reports': page = <Reports />; break;
    case '/audit': page = <Audit />; break;
    case '/device': page = <Device durable={durable} onReset={onReset} />; break;
    default: page = <NotBuilt item={current} />;
  }

  return (
    <div className={'shell' + (menuOpen ? ' menu-open' : '')}>
      <a className="skip" href="#main">Skip to the page</a>
      <aside className="side" aria-label="Menu">
        <div className="brand"><span className="logo" aria-hidden>Rx</span> RxPOS <small>rebuild</small></div>
        <nav>
          {nav.map((g) => (
            <div key={g.group || 'home'} className="group">
              {g.group && <h2>{g.group}</h2>}
              <ul>
                {g.items.map((i) => (
                  <li key={i.path}>
                    <a href={'#' + i.path} aria-current={i.path === path ? 'page' : undefined}>
                      <span>{i.label}</span>{i.key && <kbd>{i.key}</kbd>}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden />
      <div className="main-col">
        <header className="top">
          <button className="icon-btn menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-label={menuOpen ? 'Close the menu' : 'Open the menu'} aria-expanded={menuOpen}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="where">
            <strong>{session.pharmacy}</strong>
            <label className="chip plain"><Building2 size={15} aria-hidden /><span className="sr">Branch</span>
              <select value={session.branchId} onChange={(e) => { void system.switchBranch(e.target.value).then((s) => { if (s && s.signedIn) onSession(s); }); }}>
                {session.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          </div>
          <div className="status" role="status" aria-live="polite">
            {session.demo
              ? <span className="chip info"><CloudOff size={15} aria-hidden /> Demo · not connected{st?.waiting ? ` · ${st.waiting} unsent` : ''}</span>
              : <span className="chip warn"><CloudOff size={15} aria-hidden /> Offline · {st?.waiting ?? 0} waiting</span>}
            {!durable && <span className="chip warn"><HardDriveDownload size={15} aria-hidden /> Not kept: memory only</span>}
            <span className={'chip hide-sm ' + (st?.lastBackup ? 'plain' : 'warn')}><HardDriveDownload size={15} aria-hidden /> {st?.lastBackup ? 'Backup made' : 'No backup yet'}</span>
            <span className="chip plain"><CircleUser size={15} aria-hidden /> {session.user.name} · {session.user.roleName}</span>
            <button className="icon-btn" onClick={() => theme.setMode(theme.mode === 'light' ? 'dark' : 'light')} aria-label={theme.mode === 'light' ? 'Dark mode' : 'Light mode'}>
              {theme.mode === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <button className="icon-btn" onClick={onOut} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <div className="preview-bar" aria-label="Preview controls">
          <strong><Pill size={14} aria-hidden /> Preview</strong>
          <span>Fictional demo pharmacy · sign out to see the app as another staff member</span>
          {!session.training && <button className="link" onClick={() => void system.setTraining(true).then((s) => { if (s.signedIn) onSession(s); })}>Start training mode</button>}
          <label>Theme <select value={theme.themeId} onChange={(e) => theme.setThemeId(e.target.value)}>
            {GROUPS.map((g) => <optgroup key={g} label={g}>{PICKABLE.filter((t) => t.group === g).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
          </select></label>
        </div>
        {session.training && (
          <div className="training" role="status"><GraduationCap size={16} aria-hidden /> <strong>Training mode</strong> · a practice pharmacy: nothing done here reaches real sales, stock or the cloud, and it is all wiped when training stops
            <button className="link" onClick={() => void system.setTraining(false).then((s) => { if (s.signedIn) onSession(s); })}>Stop training</button></div>
        )}
        <main id="main" tabIndex={-1}>{page}</main>
      </div>
    </div>
  );
}

function NotBuilt({ item }: { item: NavItem }) {
  return (
    <>
      <h1>{item.label}</h1>
      <div className="empty">
        <Construction size={28} aria-hidden />
        <h2>Not built yet in the rebuild</h2>
        <p>This page is row {item.matrix} of the parity matrix. Until it is built and tested here, use it in the current RxPOS app.</p>
      </div>
    </>
  );
}
const NotAllowed = ({ label }: { label: string }) => (
  <div className="empty"><h1>{label}</h1><p>Your role does not include this page. Ask your administrator if you need it.</p></div>
);
const Missing = () => (<div className="empty"><h1>Page not found</h1><p><a href="#/">Back to the dashboard</a></p></div>);
