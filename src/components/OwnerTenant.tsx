// Owner console: one pharmacy (split out, 2026-12; code unchanged)
import { FEATURES, featureOn, DEFAULT_ROLES, roleKey, roleNames } from '../access.ts';
import { label, copyText, OwnerBar, slugify, genPassword, DeviceVersions, DeviceErrors } from '../pages/OwnerConsole.tsx';
import { useState, useEffect, useMemo } from 'react';
import { pharmacyDefaults, PHARMACY_FIELDS } from '../pharmacy-settings.ts';
import { toast, ask, askText } from '../feedback.tsx';
import { ArrowLeft, Globe, PauseCircle, PlayCircle, ExternalLink, Trash2, Pencil, Plus, KeyRound, Building2, Smartphone, ShieldAlert, Copy, Eraser, Search, Download, Upload, Eye, CalendarClock } from 'lucide-react';
import { Tabs, Stat, Empty, Modal } from '../ui.tsx';
import { showDate, showDateTime } from '../showdate.ts';
import { PasswordInput } from '../password.tsx';
import { downloadFile, today } from '../store.tsx';
import { cleanPlan, planLine, PLAN_PERIODS } from '../plan.ts';
import { DateInput } from '../fields.tsx';
import { allowedThemes, currentThemeId, THEMES, DEFAULT_THEMES } from '../themes.ts';
import { Logo } from '../logo.tsx';
import { OwnerLog, OwnerCopies, OwnerPayments, makeCopy } from './OwnerRecords.tsx';


export function FeatureGrid({ value, onChange }: any) {
  return (
    <div className="perm-grid">
      {FEATURES.map(([k, l, hint]) => (
        <label key={k} className="field check"><input type="checkbox" checked={featureOn(k, value[k])} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} /><span>{l}{hint && <small className="muted"> · {hint}</small>}</span></label>
      ))}
    </div>
  );
}


/** Everything about one pharmacy */
export function TenantAdmin({ id, api, url, onBack, tab, setTab }: any) {
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<any>(null);
  const [features, setFeatures] = useState<any>(null);
  const [userEdit, setUserEdit] = useState<any>(null);
  const [branchEdit, setBranchEdit] = useState<any>(null);
  const [secrets, setSecrets] = useState<any>({});
  const [testTo, setTestTo] = useState('');
  const [shownKey, setShownKey] = useState<any>(null);
  const [copying, setCopying] = useState(''); // what the copy made before an erase has reached
  const [erase, setErase] = useState<any>(null); // { typed, medicines }

  const load = async () => {
    try {
      const j = await api('/tenants/' + id);
      setD(j); setInfo({ ...pharmacyDefaults(j.settings || {}), name: j.tenant.name, slug: j.tenant.slug, notes: j.tenant.notes }); setFeatures(j.tenant.features);
    } catch (e: any) { toast(e.message, 'error'); }
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const doing = async (fn: any, ok?: any) => { setBusy(true); try { await fn(); if (ok) toast(ok); await load(); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); } };

  if (!d) return <div className="owner"><OwnerBar /><div className="page"><div className="skeleton" /></div></div>;
  const t = d.tenant;
  const address = `${url}/${t.slug}`;
  const roles = [...new Set<string>([...DEFAULT_ROLES.map((r) => r.id), ...(d.roles || []).map((r: any) => r.id)])];
  // what was changed on this tab and not saved: leaving it asks first
  const unsaved = JSON.stringify(features) !== JSON.stringify(t.features) ? 'features' : JSON.stringify(info) !== JSON.stringify({ ...pharmacyDefaults(d.settings || {}), name: t.name, slug: t.slug, notes: t.notes }) ? 'pharmacy details' : '';
  const leave = async (go: () => void) => { if (unsaved && !(await ask({ title: `Leave without saving the ${unsaved}?`, message: 'What you changed here is not saved yet.', danger: true, confirmText: 'Leave' }))) return; if (unsaved) await load(); go(); };
  const onlyAdmin = (u: any) => u.role === 'admin' && !u.disabled && d.users.filter((x: any) => x.role === 'admin' && !x.disabled).length === 1;
  const lastAdmin = (u: any) => (onlyAdmin(u) ? ` ${u.name} is the only administrator: nobody at ${t.name} could then manage staff or settings.` : '');

  const saveUser = (e: any) => { e.preventDefault(); const { _new, ...user } = userEdit; doing(async () => { await api(`/tenants/${t.id}/users`, { user }); setUserEdit(null); }, _new ? `${user.name} can now sign in` : 'User saved'); };
  // 2026-11 audit: an administrator who lost the phone with their authenticator app (only an administrator or the owner may)
  const resetTwoStep = async (u: any) => (await ask({ title: `Switch off two-step sign-in for ${u.name}?`, message: 'Only once you are sure it is really them (they lost their phone). They sign in with their password and can set it up again.', danger: true, confirmText: 'Switch off' })) && doing(() => api(`/tenants/${t.id}/users/${encodeURIComponent(u.id)}/reset-2fa`, {}), 'Two-step sign-in switched off');
  const deleteUser = async (u: any) => (await ask({ title: `Delete ${u.name}?`, message: 'They can no longer sign in on any device.' + lastAdmin(u), danger: true, confirmText: 'Delete' })) && doing(() => api(`/tenants/${t.id}/users/${encodeURIComponent(u.id)}/delete`, {}), 'User deleted');
  const saveBranch = (e: any) => { e.preventDefault(); doing(async () => { await api(`/tenants/${t.id}/branches`, { branch: branchEdit }); setBranchEdit(null); }, 'Branch saved'); };
  const deletePharmacy = async () => {
    const typed: any = await askText({ title: `Delete ${t.name}?`, message: `Its web address, staff accounts, branches and all its data are removed from the cloud. Devices signed in to it stop syncing. A copy is made first and kept 30 days, without its chat attachments. Type "${t.slug}" to confirm.`, confirmText: 'Delete pharmacy' });
    if (!typed) return;
    setBusy(true);
    try { if (typed.trim() !== t.slug) throw new Error(`That is not "${t.slug}". Nothing was deleted.`); const backup = await makeCopy(api, t.id, 'delete', setCopying); const j = await api(`/tenants/${t.id}/delete`, { confirm: typed.trim(), backup }); toast(`${t.name} deleted (${j.deleted.toLocaleString()} records)`); onBack(); }
    catch (e: any) { toast(e.message, 'error'); setBusy(false); } finally { setCopying(''); }
  };
  const deleteBranch = async (b: any) => (await ask({ title: `Delete ${b.name}?`, message: 'Its past sales stay in the reports. Move its stock to another branch first.', danger: true, confirmText: 'Delete' })) && doing(() => api(`/tenants/${t.id}/branches/${encodeURIComponent(b.id)}/delete`, {}), 'Branch deleted');

  return (
    <div className="owner">
      <OwnerBar busy={busy} onRefresh={() => leave(load)}><button data-act="plain" className="btn ghost" onClick={() => leave(onBack)}><ArrowLeft size={16} />All pharmacies</button></OwnerBar>
      <div className="page">
        <div className="page-head">
          <div><h1>{t.name} <span className={'badge ' + (t.status === 'active' ? 'ok' : 'danger')}>{t.status}</span></h1>
            <div className="sub"><a href={address} target="_blank" rel="noreferrer"><Globe size={12} /> {address}</a> · <button className="link-btn" onClick={() => copyText(address, 'Address copied')}>copy</button></div></div>
          <div className="row gap owner-actions">
            {t.status === 'active'
              ? <button data-act="stop" className="btn ghost" onClick={async () => (await ask({ title: `Suspend ${t.name}?`, message: 'Its staff cannot sign in or sync until you reactivate it. Data is kept.', danger: true, confirmText: 'Suspend' })) && doing(() => api('/tenants/' + t.id, { status: 'suspended' }), 'Suspended')}><PauseCircle size={16} />Suspend</button>
              : <button data-act="go" className="btn primary" onClick={() => doing(() => api('/tenants/' + t.id, { status: 'active' }), 'Reactivated')}><PlayCircle size={16} />Reactivate</button>}
            <a data-act="view" className="btn ghost" href={address} target="_blank" rel="noreferrer"><ExternalLink size={16} />Open</a>
          </div>
        </div>
        <Tabs value={tab} onChange={(k: string) => leave(() => setTab(k))} tabs={[['overview', 'Overview'], ['features', 'Features'], ['brand', 'Look & logo'], ['staff', `Staff (${d.users.length})`], ['branches', `Branches (${d.branches.length})`], ['data', 'Data'], ['payments', 'Payments & SMS'], ['devices', 'Devices'], ['errors', 'Device errors'], ['activity', 'Activity'], ['danger', 'Reset / delete']]} />

        {tab === 'overview' && (
          <>
            <div className="stats">
              <Stat label="Medicines" value={t.stats.products.toLocaleString()} tone="teal" />
              <Stat label="Sales" value={t.stats.sales.toLocaleString()} tone="violet" />
              {t.stats.anomalies > 0 && <Stat label="Sales to check" value={t.stats.anomalies.toLocaleString()} sub="marked checked in the pharmacy's dashboard" tone="amber" />}
              <Stat label="Records" value={t.stats.records.toLocaleString()} />
              <Stat label="Last activity" value={t.stats.lastActivity ? showDate(t.stats.lastActivity) : '—'} sub={t.stats.lastActivity ? showDateTime(t.stats.lastActivity).split(' ').slice(1).join(' ') : ''} />
            </div>
            <form className="card" onSubmit={(e) => { e.preventDefault(); doing(() => api('/tenants/' + t.id, { ...info, settings: pharmacyDefaults(info) }), 'Owner defaults saved. Devices receive them at the next sync.'); }}>
              <h3><Pencil size={17} />Shared pharmacy defaults</h3>
              <p className="muted small">These defaults sync to every device and app version. A device may override individual values locally until it chooses Use Owner defaults.</p>
              <div className="form-grid">
                <label className="field"><span>Pharmacy name</span><input required value={info.name} onChange={(e) => setInfo({ ...info, name: e.target.value })} /></label>
                {PHARMACY_FIELDS.filter(([k]) => !['name', 'priceRound', 'nonCashBankId'].includes(k)).map(([k, label, type]) => <label className="field" key={k}><span>{label}</span><input type={type} min={type === 'number' ? 0 : undefined} max={k === 'decimals' ? 6 : ['taxRate', 'minMargin'].includes(k) ? 100 : undefined} step={k === 'decimals' ? 1 : 'any'} value={info[k]} onChange={(e) => setInfo({ ...info, [k]: type === 'number' ? e.target.value === '' ? '' : Number(e.target.value) : e.target.value })} /></label>)}
                <label className="field"><span>Round worked-out prices</span><select value={info.priceRound} onChange={(e) => setInfo({ ...info, priceRound: Number(e.target.value) })}><option value={0}>To the nearest unit</option>{[10, 50, 100, 500].map((n) => <option key={n} value={n}>Up to the next {n}</option>)}</select></label>
                <label className="field"><span>Non-cash sales go to</span><select value={info.nonCashBankId} onChange={(e) => setInfo({ ...info, nonCashBankId: e.target.value })}><option value="cash-drawer">Cash at hand</option>{(d.banks || []).filter((b: any) => b.id !== 'cash-drawer').map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
                <label className="field"><span>Web address</span><div className="slug-input"><span>{url.replace(/^https?:\/\//, '')}/</span><input required value={info.slug} onChange={(e) => setInfo({ ...info, slug: slugify(e.target.value) })} /></div></label>
                <label className="field full"><span>Notes</span><input value={info.notes} onChange={(e) => setInfo({ ...info, notes: e.target.value })} /></label>
              </div>
              {info.slug !== t.slug && <p className="text-warn small">Changing the address means old links stop working; staff simply sign in at the new one. Installed apps are not affected.</p>}
              <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save</button></div>
            </form>
          </>
        )}

        {tab === 'overview' && <OwnerPayments api={api} t={t} onChanged={load} />}
        {tab === 'overview' && <PlanCard key={JSON.stringify(t.plan)} t={t} busy={busy} onSave={(plan: any) => doing(() => api('/tenants/' + t.id, { plan }), 'Plan saved. The pharmacy sees its renewal date at the next sync.')} />}

        {tab === 'brand' && <BrandingTab t={t} onSave={(branding: any, msg: any) => doing(() => api('/tenants/' + t.id, { branding }), msg)} busy={busy} />}

        {tab === 'features' && (
          <div className="card">
            <p className="muted small">Choose what this pharmacy can use. Switched-off parts disappear from every device at its next sync (within seconds).</p>
            <FeatureGrid value={features} onChange={setFeatures} />
            <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy} onClick={() => doing(() => api('/tenants/' + t.id, { features }), 'Features saved')}>Save features</button></div>
          </div>
        )}

        {tab === 'staff' && (
          <>
            <div className="row between wrap gap"><p className="muted small">Create the pharmacy's administrators here. Administrators then add their other staff themselves.</p>
              <button data-act="go" className="btn primary" onClick={() => setUserEdit({ _new: true, name: '', email: '', phone: '', role: 'admin', password: genPassword(), mustChange: true, branchId: '' })}><Plus size={16} />Add user</button></div>
            <div className="card table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Status</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {d.users.map((u: any) => (
                    <tr key={u.id} className={u.disabled ? 'dim' : ''}>
                      <td><strong>{u.name}</strong>{u.mustChangePassword && <span className="badge warn">temp password</span>}</td><td>{u.email}</td><td>{u.phone || '—'}</td>
                      <td><span className="badge">{roleNames(d, roleKey(u))}</span></td><td>{u.disabled ? 'Disabled' : 'Active'}</td>
                      <td className="actions">
                        <button data-act="change" className="btn sm ghost" onClick={() => setUserEdit({ ...u, password: '' })}>Edit</button>
                        <button data-act="plain" className="btn sm ghost" onClick={async () => { const pw = await askText({ title: `New password for ${u.name}`, minLength: 10, confirmText: 'Set password', placeholder: genPassword() }); if (pw) doing(() => api(`/tenants/${t.id}/users`, { user: { ...u, password: pw, mustChange: true } }), 'Password set. They choose their own at next sign-in.'); }}><KeyRound size={14} />Password</button>
                        <button data-act="plain" className="btn sm ghost" onClick={async () => (u.disabled || (await ask({ title: `Stop ${u.name} signing in?`, message: 'They are signed out of every device. You can enable them again at any time.' + lastAdmin(u), danger: true, confirmText: 'Disable' }))) && doing(() => api(`/tenants/${t.id}/users`, { user: { ...u, disabled: !u.disabled } }), u.disabled ? 'Enabled' : 'Disabled')}>{u.disabled ? 'Enable' : 'Disable'}</button>
                        {u.twoFactor && <button data-act="change" className="btn sm ghost" title="Switch off two-step sign-in (lost phone)" onClick={() => resetTwoStep(u)}>Reset 2-step</button>}
                        <button data-act="stop" className="btn sm danger" title={`Delete ${u.name}`} aria-label={`Delete ${u.name}`} onClick={() => deleteUser(u)}><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                  {!d.users.length && <Empty colSpan={6}>No users yet. Add the administrator.</Empty>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'branches' && (
          <>
            <div className="row between wrap gap"><p className="muted small">Branches appear on the pharmacy's devices at their next sync. Each device chooses which branch it works as.</p>
              <button data-act="go" className="btn primary" onClick={() => setBranchEdit({ name: '', address: '', phone: '', manager: '' })}><Plus size={16} />Add branch</button></div>
            <div className="branch-grid">
              {d.branches.map((b: any) => (
                <div key={b.id} className="card branch-card">
                  <div className="row between"><h3><Building2 size={18} />{b.name}</h3>
                    <span><button className="icon-btn" title="Edit" onClick={() => setBranchEdit(b)}><Pencil size={15} /></button>{b.id !== 'main' && <button className="icon-btn" title="Delete" onClick={() => deleteBranch(b)}><Trash2 size={15} /></button>}</span></div>
                  {b.address && <p className="muted small">{b.address}</p>}{b.phone && <p className="muted small">{b.phone}</p>}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'devices' && <DeviceVersions t={t} api={api} />}
        {tab === 'errors' && <DeviceErrors t={t} api={api} />}
        {tab === 'data' && <DataBrowser t={t} tables={d.tables} api={api} onChanged={load} />}

        {tab === 'payments' && (
          t.id === 'main' ? <div className="card"><p className="muted">The main pharmacy uses the Cloudflare secrets (deploy\setup-mobile-money.ps1).</p></div> : (
            <form className="card" onSubmit={(e) => { e.preventDefault(); doing(async () => { await api(`/tenants/${t.id}/secrets`, Object.fromEntries(Object.entries(secrets).filter(([, v]) => v !== undefined))); setSecrets({}); }, 'Keys saved'); }}>
              <p className="muted small">The pharmacy's own merchant keys, so its customers pay into its own account. Leave a field empty to keep the current value. Status: MTN {t.payments.mtn ? '✓' : '—'} · Airtel {t.payments.airtel ? '✓' : '—'} · SMS {t.payments.sms ? '✓' : '—'} · URA EFRIS {t.payments.efris ? `✓ (${t.payments.efrisEnv})` : '—'}</p>
              {[['MTN MoMo', [['MTN_SUBSCRIPTION_KEY', 'Collections subscription key'], ['MTN_API_USER', 'API user'], ['MTN_API_SECRET', 'API key'], ['MTN_ENV', 'Environment: sandbox or production']]],
                ['Airtel Money', [['AIRTEL_CLIENT_ID', 'Client ID'], ['AIRTEL_SECRET', 'Client secret'], ['AIRTEL_ENV', 'Environment: uat or production']]],
                ["SMS (Africa's Talking)", [['AT_USERNAME', 'Username'], ['AT_API_KEY', 'API key'], ['AT_SENDER_ID', 'Sender ID (optional)']]],
                ['URA EFRIS (fiscal receipts)', [['EFRIS_TIN', 'TIN'], ['EFRIS_DEVICE_NO', 'EFRIS device number'], ['EFRIS_PRIVATE_KEY', 'Private key (PEM text of the key registered on the EFRIS portal)'], ['EFRIS_ENV', 'Environment: test or production'],
                  ['EFRIS_LEGAL_NAME', 'Legal name as registered with URA (optional)'], ['EFRIS_BRN', 'Business registration no. (optional)'], ['EFRIS_UNIT', 'Default unit of measure code (optional)'], ['EFRIS_CATEGORY', 'Default commodity category code (optional)'], ['EFRIS_URL', 'Other address, e.g. an Offline Mode Enabler (optional)']]]].map(([title, fields]: any) => (
                <div key={title}><h3><Smartphone size={16} />{title}</h3><div className="form-grid">
                  {fields.map(([k, l]: any) => <label key={k} className={'field' + (k === 'EFRIS_PRIVATE_KEY' ? ' full' : '')}><span>{l}</span>{k === 'EFRIS_PRIVATE_KEY' ? <textarea rows={4} autoComplete="off" spellCheck={false} placeholder="-----BEGIN PRIVATE KEY----- … (left empty: kept as it is)" value={secrets[k] ?? ''} onChange={(e) => setSecrets({ ...secrets, [k]: e.target.value })} /> : /KEY|SECRET/.test(k) ? <PasswordInput autoComplete="off" value={secrets[k] ?? ''} onChange={(e: any) => setSecrets({ ...secrets, [k]: e.target.value })} /> : <input type="text" autoComplete="off" value={secrets[k] ?? ''} onChange={(e) => setSecrets({ ...secrets, [k]: e.target.value })} />}</label>)}
                </div></div>
              ))}
              <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save keys</button></div>
              <div className="notice small">
                <b>Africa's Talking (SMS):</b> create a free account at africastalking.com → open your team → Create App (the app's name is the <b>Username</b>) → Settings → API Key → generate, then paste both above and save.
                New accounts start in "sandbox" (use the username <code>sandbox</code> for testing); top up and go live to text real phones. A Sender ID is optional (it needs approval).
              </div>
              <div className="row gap">
                <input placeholder="Your phone, e.g. 0772 123456" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                <button data-act="send" type="button" className="btn ghost" disabled={busy || !t.payments.sms} title={t.payments.sms ? '' : 'Save the Africa’s Talking keys first'} onClick={async () => { setBusy(true); try { const j = await api(`/tenants/${t.id}/test-sms`, { to: testTo }); toast(j.sent ? 'Test SMS sent' : 'SMS provider answered: ' + (j.recipients?.[0]?.status || 'not sent'), j.sent ? 'success' : 'warn'); } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(false); } }}>Send test SMS</button>
              </div>
            </form>
          )
        )}

        {tab === 'activity' && <OwnerLog api={api} tenant={t.id} />}

        {tab === 'danger' && <OwnerCopies api={api} tenant={t.id} onChanged={load} />}
        {tab === 'danger' && (
          <div className="card danger-zone">
            <h3><ShieldAlert size={18} />Keys, reset and delete</h3>
            {t.id !== 'main' && (
              <div className="row between gap">
                <div><strong>Sync key</strong><p className="muted small">Owner-only key for a LAN hub or integrations. Staff never need it. Issuing a new one stops the old one.</p>
                  {shownKey && <div className="row gap"><code className="keybox grow">{shownKey}</code><button data-act="plain" className="btn ghost" onClick={() => copyText(shownKey)}><Copy size={16} /></button></div>}</div>
                <button data-act="go" className="btn ghost" onClick={async () => (await ask({ title: 'Issue a new sync key?', message: 'The old key stops working at once. A shop hub or other system that uses it stops syncing until you give it the new one. Staff sign-ins are not affected.', danger: true, confirmText: 'New key' })) && doing(async () => { const j = await api(`/tenants/${t.id}/rotate-key`, {}); setShownKey(j.syncKey); }, 'New key issued')}><KeyRound size={16} />New sync key</button>
              </div>
            )}
            <div className="row between gap">
              <div><strong>Reset data</strong><p className="muted small">Erases sales, stock, customers, suppliers, finance, prescriptions, messages and logs on every device. Staff accounts, branches, settings and (optionally) medicines are kept. A copy is made first.</p></div>
              <button data-act="stop" className="btn ghost" onClick={() => setErase({ typed: '', medicines: false })}><Eraser size={16} />Reset data</button>
            </div>
            <div className="row between gap">
              <div><strong>Delete pharmacy</strong><p className="muted small">Removes the pharmacy, its web address, staff and all its data from the cloud. A copy is made first and kept 30 days, without chat attachments.</p></div>
              <button data-act="stop" className="btn danger-solid" onClick={deletePharmacy}><Trash2 size={16} />Delete pharmacy</button>
            </div>
            {copying && !erase && <div className="notice" role="status">{copying}</div>}
          </div>
        )}
      </div>

      {erase && (
        <Modal title={`Erase ${t.name}'s data?`} onClose={() => setErase(null)} keepUnsaved={false}>
          <form onSubmit={(e) => { e.preventDefault(); const { typed, medicines } = erase; doing(async () => { try { const backup = await makeCopy(api, t.id, 'reset', setCopying); setCopying('Erasing…'); const j = await api(`/tenants/${t.id}/reset`, { confirm: typed.trim(), keepMedicines: !medicines, backup }); setErase(null); toast(`${j.cleared.toLocaleString()} records erased`); } finally { setCopying(''); } }); }}>
            <p>Sales, stock, clients, suppliers, finance, prescriptions, messages and logs are erased on every device. Staff, branches and settings stay. A copy is made first and kept 90 days, so it can be put back from this page.</p>
            <label className="field check"><input type="checkbox" checked={erase.medicines} onChange={(e) => setErase({ ...erase, medicines: e.target.checked })} /><span>Also erase the medicines and their prices</span></label>
            <label className="field"><span>Type {t.slug} to confirm</span><input required autoComplete="off" value={erase.typed} onChange={(e) => setErase({ ...erase, typed: e.target.value })} /></label>
            {copying && <div className="notice" role="status">{copying}</div>}
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" disabled={busy} onClick={() => setErase(null)}>Cancel</button><button data-act="stop" className="btn danger-solid" disabled={busy || erase.typed.trim() !== t.slug}>Erase data</button></div>
          </form>
        </Modal>
      )}
      {userEdit && (
        <Modal title={userEdit._new ? `Add user to ${t.name}` : `Edit ${userEdit.name}`} onClose={() => setUserEdit(null)}>
          <form onSubmit={saveUser}>
            <div className="form-grid">
              <label className="field"><span>Full name</span><input required value={userEdit.name} onChange={(e) => setUserEdit({ ...userEdit, name: e.target.value })} /></label>
              <label className="field"><span>Email</span><input type="email" required value={userEdit.email} onChange={(e) => setUserEdit({ ...userEdit, email: e.target.value })} /></label>
              <label className="field"><span>Phone / WhatsApp</span><input value={userEdit.phone || ''} onChange={(e) => setUserEdit({ ...userEdit, phone: e.target.value })} /></label>
              <label className="field"><span>Role</span><select value={userEdit.role} onChange={(e) => setUserEdit({ ...userEdit, role: e.target.value })}>{[...new Set<any>([...roles, userEdit.role])].map((r) => <option key={r} value={r}>{roleNames(d, r)}</option>)}</select></label>
              {d.branches.length > 1 && <label className="field"><span>Home branch</span><select value={userEdit.branchId || ''} onChange={(e) => setUserEdit({ ...userEdit, branchId: e.target.value })}><option value="">Any branch</option>{d.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
              {userEdit._new && <label className="field"><span>Temporary password</span><input required minLength={10} value={userEdit.password} onChange={(e) => setUserEdit({ ...userEdit, password: e.target.value })} /></label>}
            </div>
            {userEdit._new && <p className="muted small">Share the password privately. They will choose their own at first sign-in.</p>}
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setUserEdit(null)}>Cancel</button><button data-act="go" className="btn primary" disabled={busy}>Save</button></div>
          </form>
        </Modal>
      )}
      {branchEdit && (
        <Modal title={branchEdit.id ? `Edit ${branchEdit.name}` : 'Add branch'} onClose={() => setBranchEdit(null)}>
          <form onSubmit={saveBranch}>
            <div className="form-grid">
              {[['name', 'Branch name', true], ['code', 'Code on receipts (e.g. NTD; empty = from the name)'], ['address', 'Address / town'], ['phone', 'Phone'], ['manager', 'Manager']].map(([k, l, req]: any) => (
                <label key={k} className="field"><span>{l}</span><input required={!!req} value={branchEdit[k] || ''} onChange={(e) => setBranchEdit({ ...branchEdit, [k]: e.target.value })} /></label>))}
            </div>
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setBranchEdit(null)}>Cancel</button><button data-act="go" className="btn primary" disabled={busy}>Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}


/** Look at, search, edit, add or delete any record; export and import a whole pharmacy */
function DataBrowser({ t, tables, api, onChanged }: any) {
  const [table, setTable] = useState(tables.find((x: any) => x.t === 'products')?.t || tables[0]?.t || 'products');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [res, setRes] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [progress, setProgress] = useState('');

  const load = async () => {
    setRes(null);
    try { setRes(await api(`/tenants/${t.id}/records?t=${encodeURIComponent(table)}&offset=${offset}&q=${encodeURIComponent(q)}`)); } catch (e: any) { toast(e.message, 'error'); setRes({ total: 0, rows: [] }); }
  };
  useEffect(() => { load(); }, [table, offset]); // eslint-disable-line react-hooks/exhaustive-deps
  const cols = useMemo(() => {
    const keys = new Map<any, any>();
    for (const r of res?.rows || []) for (const k of Object.keys(r.rec || {})) if (!['id', 'updatedAt', 'hash', 'salt', 'algo', 'iter', 'items', 'alloc'].includes(k)) keys.set(k, (keys.get(k) || 0) + 1);
    return [...keys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  }, [res]);

  const saveRecord = async (e: any) => {
    e.preventDefault();
    let rec;
    try { rec = JSON.parse(edit.text); } catch { return toast('That is not valid JSON', 'error'); }
    try { await api(`/tenants/${t.id}/records`, { t: table, id: edit.id || rec.id || crypto.randomUUID(), rec }); toast('Saved. Devices get it at their next sync.'); setEdit(null); load(); onChanged(); } catch (err: any) { toast(err.message, 'error'); }
  };
  const deleteRecord = async (r: any) => {
    if (!(await ask({ title: `Delete this ${table} record?`, message: label(r.rec) || r.id, danger: true, confirmText: 'Delete' }))) return;
    try { await api(`/tenants/${t.id}/records`, { t: table, id: r.id, deleted: true }); toast('Deleted'); load(); onChanged(); } catch (err: any) { toast(err.message, 'error'); }
  };
  const exportAll = async () => {
    setProgress('Preparing download…');
    try { const j = await api(`/tenants/${t.id}/export`); downloadFile(`rxpos-${t.slug}-${today()}.json`, JSON.stringify(j), 'application/json'); } catch (e: any) { toast(e.message, 'error'); } finally { setProgress(''); }
  };
  const importFile = async (file: any) => {
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast('That file is not an RxPOS backup', 'error'); }
    const records = [];
    for (const [k, v] of Object.entries(data)) {
      if (k === 'settings' && v && typeof v === 'object') records.push({ t: 'settings', id: 'settings', rec: v });
      else if (Array.isArray(v) && /^[A-Za-z]{2,30}$/.test(k) && k !== 'license') for (const r of v) if (r?.id != null) records.push({ t: k, id: r.id, rec: r });
    }
    if (!records.length) return toast('No records found in that file', 'error');
    if (!(await ask({ title: `Import ${records.length.toLocaleString()} records into ${t.name}?`, message: 'Records with the same id are replaced; others are added. Nothing is deleted. A copy of the pharmacy is made first.', confirmText: 'Import' }))) return;
    try {
      const backup = await makeCopy(api, t.id, 'import', setProgress);
      for (let i = 0; i < records.length; i += 400) {
        setProgress(`Importing ${Math.min(i + 400, records.length).toLocaleString()} of ${records.length.toLocaleString()}…`);
        await api(`/tenants/${t.id}/records`, { records: records.slice(i, i + 400), backup });
      }
      toast(`${records.length.toLocaleString()} records imported`);
      onChanged(); load();
    } catch (e: any) { toast(e.message, 'error'); } finally { setProgress(''); }
  };

  return (
    <>
      <div className="card">
        <div className="row between gap">
          <div className="row gap">
            <select value={table} onChange={(e) => { setTable(e.target.value); setOffset(0); setQ(''); }}>
              {[...new Set<any>([...tables.map((x: any) => x.t), 'products', 'customers', 'suppliers', 'sales', 'users', 'settings'])].sort().map((x) => <option key={x} value={x}>{x} ({tables.find((y: any) => y.t === x)?.n || 0})</option>)}
            </select>
            <form className="row gap" onSubmit={(e) => { e.preventDefault(); setOffset(0); load(); }}><input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /><button data-act="view" className="btn ghost" title="Search" aria-label="Search"><Search size={16} /></button></form>
          </div>
          <div className="row gap">
            <button data-act="go" className="btn ghost" onClick={() => setEdit({ id: '', text: '{\n  \n}' })}><Plus size={16} />New record</button>
            <button data-act="file" className="btn ghost" onClick={exportAll}><Download size={16} />Export all</button>
            <label data-act="file" className="btn ghost"><Upload size={16} />Import<input type="file" accept=".json" hidden onChange={(e) => e.target.files![0] && importFile(e.target.files![0])} /></label>
          </div>
        </div>
        {progress && <div className="notice">{progress}</div>}
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Record</th>{cols.map((c) => <th key={c}>{c}</th>)}<th>Changed</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {res?.rows.map((r: any) => (
              <tr key={r.id}>
                <td><strong>{label(r.rec) || r.id}</strong><br /><small className="muted">{r.id}</small></td>
                {cols.map((c) => <td key={c} className="clip">{typeof r.rec?.[c] === 'object' ? JSON.stringify(r.rec[c]).slice(0, 40) : String(r.rec?.[c] ?? '')}</td>)}
                <td><small>{showDateTime(r.at)}</small></td>
                <td className="actions">
                  <button data-act="view" className="btn sm ghost" onClick={() => { const { hash, salt, algo, iter, ...rest } = r.rec || {}; setEdit({ id: r.id, text: JSON.stringify(table === 'users' ? rest : r.rec, null, 2), hidden: table === 'users' ? { hash, salt, algo, iter } : null }); }}><Eye size={14} />Open</button>
                  <button data-act="stop" className="btn sm danger" title="Delete this record" aria-label={`Delete ${label(r.rec) || r.id}`} onClick={() => deleteRecord(r)}><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
            {res && !res.rows.length && <Empty colSpan={cols.length + 3}>No records</Empty>}
            {!res && <tr><td colSpan={cols.length + 3}><div className="skeleton" /></td></tr>}
          </tbody>
        </table>
        {res && res.total > 50 && (
          <div className="row between p-3">
            <span className="muted small">{offset + 1}–{Math.min(offset + 50, res.total)} of {res.total.toLocaleString()}</span>
            <div className="row gap"><button data-act="plain" className="btn sm ghost" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button><button data-act="plain" className="btn sm ghost" disabled={offset + 50 >= res.total} onClick={() => setOffset(offset + 50)}>Next</button></div>
          </div>
        )}
      </div>
      {edit && (
        <Modal title={edit.id ? `${table} · ${edit.id}` : `New ${table} record`} onClose={() => setEdit(null)} wide>
          <form onSubmit={(e) => { if (edit.hidden) { try { const rec = JSON.parse(edit.text); edit.text = JSON.stringify({ ...rec, ...edit.hidden }); } catch {} } saveRecord(e); }}>
            <textarea className="json-edit" rows={18} spellCheck={false} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
            {table === 'users' && <p className="muted small">Password fields are hidden. To change a password, add <code>"password": "new-password"</code> or use the Staff tab.</p>}
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button data-act="go" className="btn primary">Save record</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}


/** Owner account: own password, and Google / GitHub accounts that can sign in (recovery) */
/** A pharmacy's plan and paid-until date (src/plan.ts). Reminders go out by email and SMS from 30 days before; nothing is
 *  ever locked when a plan runs out. */
function PlanCard({ t, busy, onSave }: any) {
  const [p, setP] = useState(() => cleanPlan(t.plan || {}));
  const set = (k: any) => (e: any) => setP({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const line = planLine(cleanPlan(p), today());
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onSave(cleanPlan(p)); }}>
      <h3><CalendarClock size={17} />Plan and renewal</h3>
      <p className="muted small">Reminders go to the contact below 30, 14, 7, 3 and 1 days before, on the day, then weekly for 90 days, and you get a list of them each evening. The pharmacy&apos;s administrators also see a notice in the app. Nothing is ever locked or stopped when a plan runs out.</p>
      <div className="form-grid">
        <label className="field"><span>Plan name</span><input value={p.name} onChange={set('name')} placeholder="Pharmacy, Premium…" /></label>
        <label className="field"><span>Price</span><input type="number" min={0} value={p.price || ''} onChange={(e) => setP({ ...p, price: Number(e.target.value) || 0 })} /></label>
        <label className="field"><span>Currency</span><input value={p.currency} maxLength={3} onChange={(e) => setP({ ...p, currency: e.target.value.toUpperCase() })} /></label>
        <label className="field"><span>Paid for</span><select value={p.period} onChange={set('period')}>{PLAN_PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field"><span>Paid until</span><DateInput value={p.paidUntil} onChange={(v: any) => setP({ ...p, paidUntil: v })} /></label>
        <label className="field"><span>Reminders to (phone)</span><input type="tel" value={p.contactPhone} onChange={set('contactPhone')} placeholder="0772 123 456" /></label>
        <label className="field"><span>Reminders to (email)</span><input type="email" value={p.contactEmail} onChange={set('contactEmail')} /></label>
        <label className="field check"><input type="checkbox" checked={p.reminders !== false} onChange={set('reminders')} /><span>Send reminders</span></label>
      </div>
      {line && <p className="small">{line}</p>}
      <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy}>Save plan</button></div>
    </form>
  );
}


/** Make an uploaded logo small (max 256 px PNG) so it loads fast everywhere */
function shrinkImage(file: any): Promise<any> {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/svg+xml' && file.size < 120000) { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); return; }
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 256 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('That file is not an image'));
    img.src = URL.createObjectURL(file);
  });
}


/** Owner: the pharmacy's logo and the colour themes its staff may choose from */
function BrandingTab({ t, onSave, busy }: any) {
  const b = t.branding || {};
  const [logo, setLogo] = useState(b.logo || '');
  // 12 Dec 2026: Clinic is what a pharmacy has until the owner turns on more of the themes here (allowedThemes)
  const [themes, setThemes] = useState(() => new Set<any>(allowedThemes(b).filter((x: any) => !x.twinOf).map((x: any) => x.id)));
  const [def, setDef] = useState(currentThemeId(b.defaultTheme || ''));
  const pick = async (file: any) => { try { const d = await shrinkImage(file); if (d.length > 200000) throw new Error('That logo is too large even after resizing. Use a simpler image.'); setLogo(d); } catch (e: any) { toast(e.message, 'error'); } };
  const toggle = (id: any) => { const n = new Set<any>(themes); n.has(id) ? n.delete(id) : n.add(id); setThemes(n); };
  const all = themes.size === THEMES.length;
  const onlyDefault = themes.size === DEFAULT_THEMES.length && DEFAULT_THEMES.every((id) => themes.has(id));
  return (
    <div className="stack">
      <div className="card">
        <h3>Logo</h3>
        <div className="row gap brand-row">
          <div className="logo-preview">{logo ? <img src={logo} alt="Pharmacy logo" /> : <Logo size={64} />}</div>
          <div className="stack">
            <p className="muted small">Shown on the pharmacy's sign-in page, the app menu and printed receipts. PNG, JPG or SVG; square works best.</p>
            <div className="row gap">
              <label data-act="file" className="btn ghost"><Upload size={16} />Choose image<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => e.target.files![0] && pick(e.target.files![0])} /></label>
              {logo && <button data-act="go" className="btn ghost" onClick={() => setLogo('')}><Trash2 size={16} />Use the RxPOS logo</button>}
            </div>
          </div>
        </div>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy || logo === (b.logo || '')} onClick={() => onSave({ logo }, 'Logo saved. Devices show it at their next sync.')}>Save logo</button></div>
      </div>
      <div className="card">
        <div className="row between"><h3>Themes this pharmacy can use</h3>
          <button data-act="view" className="btn sm ghost" onClick={() => setThemes(all ? new Set<any>(DEFAULT_THEMES) : new Set<any>(THEMES.map((x) => x.id)))}>{all ? 'Only the RxPOS look' : 'Allow all'}</button></div>
        <p className="muted small">Staff pick from these with the palette button. Every pharmacy has the RxPOS look (Light, Dark and High contrast); tick more themes to offer them too. Allow at least 3. {themes.size} of {THEMES.length} allowed.</p>
        <div className="theme-grid">
          {THEMES.map((x) => (
            <label key={x.id} className={'theme-card' + (themes.has(x.id) ? ' on' : '')}>
              <input type="checkbox" checked={themes.has(x.id)} onChange={() => toggle(x.id)} />
              <span className="theme-demo" style={{ background: x.c.bg, borderColor: x.c.borderStrong }}>
                <i style={{ background: x.c.sidebar }} /><b style={{ background: x.c.surface, borderColor: x.c.border }}><em style={{ background: `linear-gradient(135deg, ${x.c.primary}, ${x.c.primary2})` }} /><u style={{ background: x.c.muted }} /></b>
              </span>
              <span className="theme-name">{x.name}<small className="muted">{x.group ? x.group + ' · ' : ''}{x.base}{x.inspired && x.inspired !== x.name ? ' · ' + x.inspired : ''}</small></span>
            </label>
          ))}
        </div>
        <div className="form-grid">
          <label className="field"><span>Default theme for new devices</span>
            <select value={def} onChange={(e) => setDef(e.target.value)}><option value="">Device decides (light / dark)</option>{THEMES.filter((x) => themes.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        </div>
        <div className="form-actions"><button data-act="go" className="btn primary" disabled={busy || themes.size < 3} onClick={() => onSave({ themes: onlyDefault ? [] : [...themes], themesV: 2, defaultTheme: themes.has(def) ? def : '' }, 'Themes saved')}>Save themes</button></div>
      </div>
    </div>
  );
}
