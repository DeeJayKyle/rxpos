// The rebuild's application shell (Phase 3–4): menu by permission, status always in sight, themes, keyboard keys.
// It runs on fictional preview data and stores nothing; the pages behind the menu are built in later phases and say so.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Building2, CircleUser, CloudOff, CloudUpload, CheckCircle2, Menu, X, GraduationCap, HardDriveDownload, Moon, Sun, Construction, AlertTriangle,
} from 'lucide-react';
import { BUILT_IN_ROLES } from '../domain/permissions.ts';
import { visibleNav, allNavItems, type NavItem } from './nav.ts';
import { apply, resolve, PICKABLE, GROUPS, DEFAULT } from './theme.ts';

type SyncState = { kind: 'synced'; at: string } | { kind: 'offline'; waiting: number } | { kind: 'syncing'; waiting: number } | { kind: 'attention'; reason: string };
type Backup = { kind: 'ok'; at: string } | { kind: 'missing' };

/** Fictional preview pharmacy: nothing here is real data */
const PREVIEW = {
  pharmacy: 'Demo Pharmacy (preview)',
  branches: ['Main', 'East branch'],
  staff: { admin: 'Grace (Administrator)', manager: 'Peter (Manager)', pharmacist: 'Ruth (Pharmacist)', dispenser: 'Sam (Dispenser)', cashier: 'Ann (Cashier)' } as Record<string, string>,
};
const SYNC_STATES: Record<string, SyncState> = {
  synced: { kind: 'synced', at: '14:05' },
  offline: { kind: 'offline', waiting: 3 },
  syncing: { kind: 'syncing', waiting: 2 },
  attention: { kind: 'attention', reason: '1 change refused: review it on This Device' },
};

const useHashPath = () => {
  const read = () => decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const [path, setPath] = useState(read);
  useEffect(() => { const on = () => setPath(read()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return [path, (p: string) => { location.hash = p; }] as const;
};
const saved = (k: string, d: string) => { try { return localStorage.getItem('rxnext-' + k) ?? d; } catch { return d; } };
const save = (k: string, v: string) => { try { localStorage.setItem('rxnext-' + k, v); } catch { /* blocked: per-session only */ } };

function SyncChip({ s }: { s: SyncState }) {
  if (s.kind === 'synced') return <span className="chip ok"><CheckCircle2 size={15} aria-hidden /> Synced {s.at}</span>;
  if (s.kind === 'offline') return <span className="chip warn"><CloudOff size={15} aria-hidden /> Offline · {s.waiting} waiting</span>;
  if (s.kind === 'syncing') return <span className="chip info"><CloudUpload size={15} aria-hidden /> Syncing · {s.waiting} waiting</span>;
  return <span className="chip danger"><AlertTriangle size={15} aria-hidden /> Needs attention</span>;
}

export function App() {
  const [path, go] = useHashPath();
  const [roleId, setRoleId] = useState(() => saved('role', 'cashier'));
  const [branch, setBranch] = useState(PREVIEW.branches[0]!);
  const [themeId, setThemeId] = useState(() => saved('theme', DEFAULT.light));
  const [mode, setMode] = useState<'light' | 'dark'>(() => (saved('mode', 'light') === 'dark' ? 'dark' : 'light'));
  const [syncKey, setSyncKey] = useState('synced');
  const [training, setTraining] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const backup: Backup = { kind: 'ok', at: 'today 01:40' };

  const role = BUILT_IN_ROLES.find((r) => r.id === roleId) ?? BUILT_IN_ROLES[0]!;
  const nav = useMemo(() => visibleNav(role), [role]);
  const flat = nav.flatMap((g) => g.items);
  const current: NavItem | undefined = allNavItems().find((i) => i.path === path);
  const allowed = flat.some((i) => i.path === path);
  const sync = SYNC_STATES[syncKey] ?? SYNC_STATES['synced']!;

  useEffect(() => { apply(resolve(themeId, mode)); save('theme', themeId); save('mode', mode); }, [themeId, mode]);
  useEffect(() => { save('role', roleId); }, [roleId]);
  useEffect(() => { setMenuOpen(false); }, [path]);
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
  else if (current.path === '/') page = <Home onGo={go} items={flat} role={role.name} sync={sync} backup={backup} />;
  else page = <NotBuilt item={current} />;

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
            <strong>{PREVIEW.pharmacy}</strong>
            <label className="chip plain"><Building2 size={15} aria-hidden /><span className="sr">Branch</span>
              <select value={branch} onChange={(e) => setBranch(e.target.value)}>{PREVIEW.branches.map((b) => <option key={b}>{b}</option>)}</select>
            </label>
          </div>
          <div className="status" role="status" aria-live="polite">
            <SyncChip s={sync} />
            {backup.kind === 'ok'
              ? <span className="chip plain hide-sm"><HardDriveDownload size={15} aria-hidden /> Backup {backup.at}</span>
              : <span className="chip danger"><HardDriveDownload size={15} aria-hidden /> No backup</span>}
            <span className="chip plain"><CircleUser size={15} aria-hidden /> {PREVIEW.staff[role.id] ?? role.name}</span>
            <button className="icon-btn" onClick={() => setMode(mode === 'light' ? 'dark' : 'light')} aria-label={mode === 'light' ? 'Dark mode' : 'Light mode'}>
              {mode === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </header>
        {training && (
          <div className="training" role="status"><GraduationCap size={16} aria-hidden /> <strong>Training mode</strong> · practice database: nothing reaches real sales, stock or the cloud
            <button className="link" onClick={() => setTraining(false)}>Stop training</button></div>
        )}
        <div className="preview-bar" aria-label="Preview controls">
          <strong>Preview controls</strong>
          <label>See the menu as <select value={roleId} onChange={(e) => setRoleId(e.target.value)}>{BUILT_IN_ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>Sync status <select value={syncKey} onChange={(e) => setSyncKey(e.target.value)}>
            <option value="synced">Synced</option><option value="offline">Offline, 3 waiting</option><option value="syncing">Syncing</option><option value="attention">Needs attention</option>
          </select></label>
          <label>Theme <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
            {GROUPS.map((g) => <optgroup key={g} label={g}>{PICKABLE.filter((t) => t.group === g).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
          </select></label>
          <label className="check"><input type="checkbox" checked={training} onChange={(e) => setTraining(e.target.checked)} /> Training mode</label>
        </div>
        {sync.kind === 'attention' && <div className="banner danger" role="alert"><AlertTriangle size={16} aria-hidden /> {sync.reason}</div>}
        <main id="main" tabIndex={-1}>{page}</main>
      </div>
    </div>
  );
}

function Home({ onGo, items, role, sync, backup }: { onGo: (p: string) => void; items: NavItem[]; role: string; sync: SyncState; backup: Backup }) {
  const quick = items.filter((i) => i.key);
  const waiting = sync.kind === 'offline' || sync.kind === 'syncing' ? sync.waiting : 0;
  return (
    <>
      <h1>Dashboard</h1>
      <p className="lead">This is the RxPOS rebuild preview, signed in as {role}. It uses made-up data and stores nothing.</p>
      <div className="bento">
        <section className="tile hero">
          <h2>Quick start</h2>
          <div className="quick">
            {quick.map((i) => <button key={i.path} className="btn" onClick={() => onGo(i.path)}>{i.label} <kbd>{i.key}</kbd></button>)}
            {!quick.length && <p>No till pages for this role.</p>}
          </div>
        </section>
        <section className="tile">
          <h2>Unsent work</h2>
          <p className="big">{waiting}</p>
          <p>{waiting ? `${waiting} changes on this device wait for the cloud. They are kept through restarts and sign-out.` : 'Everything on this device is in the cloud.'}</p>
        </section>
        <section className="tile">
          <h2>Backup</h2>
          <p className="big small-big">{backup.kind === 'ok' ? 'OK' : 'Missing'}</p>
          <p>{backup.kind === 'ok' ? `Last device backup ${backup.at}.` : 'No backup yet on this device.'}</p>
        </section>
        <section className="tile wide">
          <h2>What this preview has</h2>
          <ul className="ticks">
            <li>The live app's {allNavItems().length} menu pages, shown by the same permissions and keys (F2, F3, F4, F6, F7)</li>
            <li>All 33 colour themes and their dark twins, with the same colours as the live app</li>
            <li>Branch, staff member, sync, unsent work, backup and training mode always in sight, in words as well as colour</li>
          </ul>
          <p>The pages themselves come in the next phases. Each one says so until it is built and tested.</p>
        </section>
      </div>
    </>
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
