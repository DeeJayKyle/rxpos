import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Crown, Plus, RefreshCw, KeyRound, Copy, Search, LogOut, Building2, ArrowLeft, Users, Globe, MessageCircle, ExternalLink, UserCog, CalendarClock, LifeBuoy } from 'lucide-react';
import { planState } from '../plan.ts';
import { DEFAULT_FEATURES } from '../access.ts';
import { ownerApi, cleanUrl, cloudUrl, whatsappLink } from '../cloud.ts';
import { Modal, Empty, Stat, Tabs } from '../ui.tsx';
import { toast } from '../feedback.tsx';
import { Logo } from '../logo.tsx';
import { today } from '../store.tsx';
import { isWeb } from '../platform.ts';





import { showDate, showDateTime } from '../showdate.ts';
import { TenantAdmin, FeatureGrid } from '../components/OwnerTenant.tsx';
import { OwnerLog, OwnerUsage, OwnerCopies } from '../components/OwnerRecords.tsx';
import { OwnerSignIn, OwnerCodeStep, OwnerAccount, SupportDetails } from '../components/OwnerAccount.tsx';
import { TillsBehind } from '../components/OwnerDevices.tsx';
export { DeviceVersions, DeviceErrors } from '../components/OwnerDevices.tsx';

const KEY = 'rxpos-owner-key';
/** GitHub mark (brand icons are not in lucide) */
export const Github = ({ size = 16 }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>;
export const slugify = (s: any) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export const genPassword = () => { const w = ['Amber', 'Cedar', 'Coral', 'Delta', 'Falcon', 'Harbor', 'Indigo', 'Jade', 'Lotus', 'Maple', 'Nova', 'Orchid', 'River', 'Sage', 'Tulip', 'Willow']; const r = (n: any) => crypto.getRandomValues(new Uint32Array(1))[0] % n; return `${w[r(16)]}-${1000 + r(9000)}-${w[r(16)]}`; };
export const label = (r: any) => r?.name || r?.title || r?.number || r?.email || r?.action || r?.batch || r?.type || '';

/** Copies, and says so; where the browser refuses, says that too */
export const copyText = (text: any, done = 'Copied') => (navigator.clipboard?.writeText(text) || Promise.reject(new Error())).then(() => toast(done), () => toast('The browser did not allow copying. Select the text and copy it yourself.', 'error'));
/** Which lists a pharmacy is in: to renew, suspended, quiet (nothing sent for 7 days) */
export const tenantIs = (t: any, which: string, day: string) => which === 'renew' ? ['due', 'grace', 'overdue'].includes(planState(t.plan, day).state)
  : which === 'suspended' ? t.status !== 'active'
    : which === 'quiet' ? t.status === 'active' && (!t.stats.lastActivity || Date.now() - Date.parse(t.stats.lastActivity) > 7 * 864e5)
      : which === 'check' ? t.stats.anomalies > 0 : true;
const SHOW = [['all', 'All'], ['renew', 'To renew'], ['quiet', 'Quiet for 7 days'], ['check', 'Sales to check'], ['suspended', 'Suspended']];

/** RxPOS owner console (web only): create and manage every client pharmacy. */
export default function OwnerConsole() {
  const url = cleanUrl(cloudUrl());
  // Owner session token (or the master key) for this browser tab
  const [ownerKey, setOwnerKey] = useState(() => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } });
  const [tenants, setTenants] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  // the pharmacy being managed is in the address, so the browser's Back returns to the list and a reload stays here
  const [params, setParams] = useSearchParams();
  const open = params.get('p');
  const setOpen = (id: any) => setParams(id ? { p: id } : {});
  const [q, setQ] = useState('');
  const [show, setShow] = useState('all');
  const [sort, setSort] = useState('name');
  const [creating, setCreating] = useState<any>(null);
  const [created, setCreated] = useState<any>(null);
  const [account, setAccount] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);

  const api = (path: any, body: any) => ownerApi(url, ownerKey, path, body);
  const signOut = () => { try { sessionStorage.removeItem(KEY); } catch {} setOwnerKey(''); setTenants(null); setOpen(null); };
  const load = async (key = ownerKey, fresh = false) => {
    if (!key || key.startsWith('h.')) return; // a half pass opens nothing until its code is typed
    setBusy(true);
    try { const j = await ownerApi(url, key, fresh ? '/tenants?fresh=1' : '/tenants'); setTenants(j.tenants); }
    catch (e: any) { toast(e.message, 'error'); if (/sign in again|owner key|expired/i.test(e.message)) signOut(); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const signedIn = (token: any, mustSetPassword: any) => {
    try { sessionStorage.setItem(KEY, token); } catch {}
    setOwnerKey(token); load(token);
    if (mustSetPassword) { setAccount(true); toast('Signed in with the master key. Set your own owner password now.', 'info'); }
  };

  const listed = useMemo(() => {
    const words = q.trim().toLowerCase();
    const by: Record<string, (a: any, b: any) => number> = { name: (a, b) => a.name.localeCompare(b.name), active: (a, b) => String(b.stats.lastActivity || '').localeCompare(String(a.stats.lastActivity || '')),
      renewal: (a, b) => String(a.plan?.paidUntil || '9').localeCompare(String(b.plan?.paidUntil || '9')), sales: (a, b) => b.stats.sales - a.stats.sales };
    return (tenants || []).filter((t: any) => tenantIs(t, show, today()) && (!words || `${t.name} ${t.slug} ${t.notes || ''} ${t.plan?.contactPhone || ''} ${t.plan?.contactEmail || ''}`.toLowerCase().includes(words))).sort(by[sort]);
  }, [tenants, q, show, sort]);

  if (!isWeb) return (
    <div className="auth-bg owner-login"><div className="auth-side span-all"><div className="auth-card">
      <div className="brand big"><Logo size={40} /> RxPOS</div>
      <p className="muted center">The owner console is available on the web version only.</p>
      <a data-act="plain" className="btn ghost block" href="#/">← Back to RxPOS</a>
    </div></div></div>
  );
  if (!ownerKey) return <OwnerSignIn url={url} onSignedIn={signedIn} />;
  if (ownerKey.startsWith('h.')) return <OwnerCodeStep url={url} half={ownerKey} onSignedIn={signedIn} onCancel={signOut} />;

  const create = async (e: any) => {
    e.preventDefault();
    setBusy(true);
    try {
      const c = creating;
      const j = await api('/tenants', {
        name: c.name.trim(), slug: c.slug, address: c.address, phone: c.phone, notes: c.notes, features: c.features,
        branches: c.branches.split(',').map((x: any) => x.trim()).filter(Boolean).map((name: any) => ({ name })),
        admin: { name: c.adminName, email: c.adminEmail, phone: c.adminPhone, password: c.adminPassword, mustChange: c.mustChange },
      });
      setCreated({ tenant: j.tenant, syncKey: j.syncKey, email: c.adminEmail.trim().toLowerCase(), adminName: c.adminName, phone: c.adminPhone, password: c.adminPassword });
      setCreating(null);
      await load();
    } catch (err: any) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  const copy = (text: any) => copyText(text);
  const webAddress = (t: any) => `${url}/${t.slug}`;
  const welcome = (c: any) => `Welcome to RxPOS, ${c.adminName || ''}!\n\nYour pharmacy: ${c.tenant.name}\nWeb: ${webAddress(c.tenant)}\nEmail: ${c.email}\nPassword: ${c.password}\n\nWindows & Android apps: sign in with the same email and password. You'll be asked to choose your own password the first time. Then add your staff in Users & Roles.`;

  if (open) return <TenantAdmin key={open} id={open} api={api} url={url} tab={params.get('tab') || 'overview'} setTab={(tab: string) => setParams({ p: open, ...(tab === 'overview' ? {} : { tab }) }, { replace: true })} onBack={() => { setOpen(null); load(); }} />;

  const view = params.get('view') || '';
  const counted = (tenants || []).map((t: any) => t.stats.countedAt).filter(Boolean).sort()[0];
  const active = tenants?.filter((t: any) => t.status === 'active').length || 0;
  return (
    <div className="owner">
      <OwnerBar busy={busy} onRefresh={() => load(ownerKey, true)} onLock={signOut}><button data-act="plain" className="btn ghost" onClick={() => setAccount(true)}><UserCog size={16} />Owner account</button><button data-act="view" className="btn ghost" onClick={() => setSupportOpen(true)}><LifeBuoy size={16} />Support details</button><a data-act="go" className="btn ghost" href="/sign-in" title="The new RxPOS app (rxposug.com)"><ExternalLink size={16} />New RxPOS app</a></OwnerBar>
      {account && <OwnerAccount api={api} onClose={() => setAccount(false)} />}
      {supportOpen && <SupportDetails api={api} onClose={() => setSupportOpen(false)} />}
      <div className="page">
        <Tabs id="owner" value={view} onChange={(v: string) => setParams(v ? { view: v } : {})} tabs={[['', 'Pharmacies'], ['log', 'Activity'], ['usage', 'Cloud use'], ['copies', 'Copies']]} />
        {view === 'log' && <OwnerLog api={api} />}
        {view === 'usage' && <OwnerUsage api={api} tenants={tenants} />}
        {view === 'copies' && <OwnerCopies api={api} onChanged={() => load()} />}
        {!view && <><div className="page-head">
          <div><h1>Client pharmacies</h1><div className="sub">Each has its own address, data and staff</div></div>
          <button data-act="go" className="btn primary" onClick={() => setCreating({ name: '', slug: '', slugEdited: false, address: '', phone: '', notes: '', branches: '', adminName: '', adminEmail: '', adminPhone: '', adminPassword: genPassword(), mustChange: true, features: { ...DEFAULT_FEATURES } })}><Plus size={16} />New pharmacy</button>
        </div>
        <div className="stats">
          <Stat label="Pharmacies" value={tenants?.length ?? '…'} icon={Building2} tone="teal" />
          <Stat label="Active" value={active} tone="violet" />
          <Stat label="Suspended" value={(tenants?.length || 0) - active} tone="red" />
          <Stat label="Staff accounts" value={tenants?.reduce((a: any, t: any) => a + t.stats.users, 0) ?? '…'} icon={Users} />
          <Stat label="Renewals due" value={tenants?.filter((t: any) => ['due', 'grace', 'overdue'].includes(planState(t.plan, today()).state)).length ?? '…'} sub="within 30 days or overdue" icon={CalendarClock} tone="amber" />
        </div>
        <TillsBehind api={api} />
        {tenants?.length > 1 && (
          <div className="row gap wrap owner-find">
            <label className="search-box"><Search size={16} /><input type="search" aria-label="Find a pharmacy" placeholder="Name, address, note or phone" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <div className="chips" role="group" aria-label="Show">{SHOW.map(([k, l]) => { const n = tenants.filter((t: any) => tenantIs(t, k, today())).length; return (k === 'all' || n > 0 || show === k) && <button key={k} type="button" className={'chip' + (show === k ? ' active' : '')} aria-pressed={show === k} onClick={() => setShow(k)}>{l} ({n})</button>; })}</div>
            <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">By name</option><option value="active">Last active first</option><option value="renewal">Next to renew first</option><option value="sales">Most sales first</option></select>
          </div>
        )}
        <div className="branch-grid">
          {listed.map((t: any) => (
            <div key={t.id} className={'card branch-card tenant-card' + (t.status !== 'active' ? ' dim' : '')} onClick={() => setOpen(t.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(t.id)}>
              <div className="row between"><h3><Building2 size={18} />{t.name}</h3><span className={'badge ' + (t.status === 'active' ? 'ok' : 'danger')}>{t.status}</span></div>
              <a className="small tenant-url" href={webAddress(t)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><Globe size={12} /> {webAddress(t).replace(/^https?:\/\//, '')}</a>
              <div className="kv"><span>Medicines</span><strong>{t.stats.products.toLocaleString()}</strong></div>
              <div className="kv"><span>Staff · branches</span><strong>{t.stats.users} · {t.stats.branches || 1}</strong></div>
              <div className="kv"><span>Sales recorded</span><strong>{t.stats.sales.toLocaleString()}</strong></div>
              {t.stats.anomalies > 0 && <div className="kv" title="Sales the cloud found something wrong with (not yet marked checked in the pharmacy)"><span>Sales to check</span><strong className="warn-text"><b>{t.stats.anomalies.toLocaleString()}</b></strong></div>}
              <div className="kv"><span>Last activity</span><strong>{t.stats.lastActivity ? showDateTime(t.stats.lastActivity) : '—'}</strong></div>
              {t.plan?.paidUntil && (() => { const st = planState(t.plan, today()); return <div className="kv"><span>{t.plan.name || 'Plan'} · paid until</span><strong className={['grace', 'overdue'].includes(st.state) ? 'warn-text' : ''}>{showDate(t.plan.paidUntil)}{st.daysLeft < 0 ? ` (${-st.daysLeft} days over)` : st.state === 'due' ? ` (${st.daysLeft} days)` : ''}</strong></div>; })()}
              {t.notes && <p className="muted small">{t.notes}</p>}
              <button data-act="page" className="btn sm primary">Manage <ArrowLeft size={14} className="flip-180" /></button>
            </div>
          ))}
          {tenants && !listed.length && <Empty>{tenants.length ? 'No pharmacy matches. Change the search or press All.' : 'No pharmacies yet'}</Empty>}
          {!tenants && <div className="skeleton" />}
        </div>
        {counted && <p className="muted small">Medicines, staff and sales were counted {showDateTime(counted)}. Refresh counts them again.</p>}</>}
      </div>

      {creating && (
        <Modal title="New pharmacy" onClose={() => setCreating(null)} wide>
          <form onSubmit={create}>
            <div className="form-grid">
              <label className="field"><span>Pharmacy name</span><input required autoFocus value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value, slug: creating.slugEdited ? creating.slug : slugify(e.target.value) })} /></label>
              <label className="field"><span>Web address</span><div className="slug-input"><span>{url.replace(/^https?:\/\//, '')}/</span><input required pattern="[a-z0-9](?:[a-z0-9\-]{0,38}[a-z0-9])?" title="Small letters, numbers and dashes, up to 40" value={creating.slug} onChange={(e) => setCreating({ ...creating, slug: slugify(e.target.value), slugEdited: true })} /></div></label>
              <label className="field"><span>Address / town</span><input value={creating.address} onChange={(e) => setCreating({ ...creating, address: e.target.value })} /></label>
              <label className="field"><span>Pharmacy phone</span><input value={creating.phone} onChange={(e) => setCreating({ ...creating, phone: e.target.value })} /></label>
              <label className="field full"><span>Extra branches (optional, comma-separated; "Main branch" is always created)</span><input value={creating.branches} onChange={(e) => setCreating({ ...creating, branches: e.target.value })} placeholder="e.g. Ntinda, Kireka" /></label>
              <label className="field full"><span>Notes (contact person, plan, renewal date…)</span><input value={creating.notes} onChange={(e) => setCreating({ ...creating, notes: e.target.value })} /></label>
            </div>
            <h3>Administrator account</h3>
            <div className="form-grid">
              <label className="field"><span>Full name</span><input required value={creating.adminName} onChange={(e) => setCreating({ ...creating, adminName: e.target.value })} /></label>
              <label className="field"><span>Email (Gmail works)</span><input type="email" required value={creating.adminEmail} onChange={(e) => setCreating({ ...creating, adminEmail: e.target.value })} /></label>
              <label className="field"><span>Phone / WhatsApp</span><input value={creating.adminPhone} onChange={(e) => setCreating({ ...creating, adminPhone: e.target.value })} placeholder="07XX XXX XXX" /></label>
              <label className="field"><span>Temporary password</span><div className="row gap"><input required minLength={10} value={creating.adminPassword} onChange={(e) => setCreating({ ...creating, adminPassword: e.target.value })} /><button type="button" className="icon-btn" title="New password" onClick={() => setCreating({ ...creating, adminPassword: genPassword() })}><RefreshCw size={16} /></button></div></label>
              <label className="field check full"><input type="checkbox" checked={creating.mustChange} onChange={(e) => setCreating({ ...creating, mustChange: e.target.checked })} /><span>Ask them to choose their own password at first sign-in</span></label>
            </div>
            <h3>Features</h3>
            <FeatureGrid value={creating.features} onChange={(features: any) => setCreating({ ...creating, features })} />
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setCreating(null)}>Cancel</button><button data-act="go" className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create pharmacy'}</button></div>
          </form>
        </Modal>
      )}

      {created && (
        <Modal title={`${created.tenant.name} is ready`} onClose={() => setCreated(null)}>
          <div className="stack">
            <div className="kv"><span>Web address</span><strong><a href={webAddress(created.tenant)} target="_blank" rel="noreferrer">{webAddress(created.tenant)}</a></strong></div>
            <div className="kv"><span>Administrator</span><strong>{created.email}</strong></div>
            <div className="kv"><span>Temporary password</span><strong>{created.password}</strong></div>
            <div className="row gap">
              <button data-act="send" className="btn primary" onClick={() => copy(welcome(created))}><Copy size={16} />Copy welcome message</button>
              {created.phone && <a data-act="send" className="btn ghost" target="_blank" rel="noreferrer" href={whatsappLink(created.phone.replace(/^0/, '256'), welcome(created))}><MessageCircle size={16} />Send on WhatsApp</a>}
            </div>
            <details><summary className="muted small">Pharmacy sync key (owner only)</summary>
              <div className="notice"><KeyRound size={16} /> Shown only once. Only needed for a LAN hub or integrations; staff never need it.</div>
              <div className="row gap"><code className="keybox grow">{created.syncKey}</code><button data-act="plain" className="btn ghost" onClick={() => copy(created.syncKey)}><Copy size={16} /></button></div></details>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function OwnerBar({ busy, onRefresh, onLock, children }: any) {
  return (
    <header className="topbar">
      <div className="brand text-ink"><Logo size={30} /> RxPOS <span className="badge"><Crown size={12} /> Owner</span></div>
      {children}
      <div className="spacer grow" />
      {onRefresh && <button data-act="change" className="btn ghost" onClick={onRefresh} disabled={busy}><RefreshCw size={16} />Refresh</button>}
      {onLock && <button data-act="stop" className="btn ghost" onClick={onLock}><LogOut size={16} />Lock</button>}
    </header>
  );
}
