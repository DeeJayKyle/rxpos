import { useContextMenu } from '../listcontrols.tsx';
import { useState } from 'react';
import { UserPlus, ShieldCheck, KeyRound, Trash2, Plus, Copy, LogOut, Pencil, Ellipsis, Ban, CheckCircle2 } from 'lucide-react';
import { DataTable } from '../datatable.tsx';
import { useStore, makePassword, uid, put, del, audit, normalizePhone } from '../store.tsx';
import { ROLE_IDEAS, ROLE_WORDS } from '../roleideas.ts';
import { PERMISSIONS, rolesOf, roleKey, roleNames, DEFAULT_ROLES, PERMS_VERSION } from '../access.ts';
import { Modal, Tabs } from '../ui.tsx';
import { ask, askText, toast } from '../feedback.tsx';
import { twoStep, endSessionsOf } from '../cloud.ts';
import { PasswordInput } from '../password.tsx';

/** Staff accounts and roles. Every person signs in with their own email; roles decide what they can do. */
export default function Users() {
  const { db, update, user, branchId, syncCfg } = useStore();
  const [tab, setTab] = useState('users');
  const [edit, setEdit] = useState<any>(null);
  const [roleEdit, setRoleEdit] = useState<any>(null);
  const allRoles = rolesOf(db);
  // Administrator accounts are created by the RxPOS owner; here admins manage everyone else
  const roles = (u: any) => allRoles.filter((r) => r.id !== 'admin' || u?.role === 'admin');
  const isAdminRow = (u: any) => u.role === 'admin' && u.id !== user.id;
  const hasRole = (u: any, id: string) => u.role === id || (u.roles || []).includes(id);
  const tick = (key: 'roles' | 'branchIds', id: string, on: boolean) => setEdit({ ...edit, [key]: on ? [...(edit[key] || []), id] : (edit[key] || []).filter((x: any) => x !== id) });

  const saveUser = async (e: any) => {
    e.preventDefault();
    const email = edit.email.trim().toLowerCase();
    const username = (edit.username || '').trim().toLowerCase();
    if (!email && !username) return toast('Give the person an email or a username to sign in with', 'error');
    if (username && !/^[a-z0-9._-]{3,30}$/.test(username)) return toast('A username is 3–30 letters, numbers, dot, dash or underscore (no spaces)', 'error');
    if (email && db.users.some((u: any) => u.email === email && u.id !== edit.id)) return toast('Another user already has that email', 'error');
    if (username && db.users.some((u: any) => (u.username || '').toLowerCase() === username && u.id !== edit.id)) return toast('Another user already has that username', 'error');
    if (edit._new && edit.password.length < 10) return toast('Use a password of at least 10 characters', 'error');
    const { _new, password, ...rec } = edit;
    const pw = _new ? await makePassword(password) : {};
    update((d: any) => {
      // the first role is not listed twice, and the home branch is one they work at
      if (rec.roles) rec.roles = rec.roles.filter((r: any) => r !== rec.role);
      if (rec.branchIds?.length && rec.branchId && !rec.branchIds.includes(rec.branchId)) rec.branchId = rec.branchIds[0];
      put(d, 'users', { ...(d.users.find((u: any) => u.id === rec.id) || {}), ...rec, email, username, phone: rec.phone?.trim(), whatsapp: rec.whatsapp?.trim(), ...pw });
      audit(d, user, _new ? 'User added' : 'User updated', `${rec.name} (${roleNames(d, roleKey(rec))})`, branchId);
    });
    toast(_new ? `${rec.name} can now sign in` : 'User saved');
    setEdit(null);
  };

  const resetTwoStep = async (u: any) => {
    if (!(await ask({ title: `Switch off two-step sign-in for ${u.name}?`, message: 'Only if they lost their phone. They sign in with the password and can set it up again.', confirmText: 'Switch off', danger: true }))) return;
    try { await twoStep(syncCfg, '/reset', { uid: u.id }); toast(`Two-step sign-in switched off for ${u.name}`); } catch (e: any) { toast(e.message, 'error'); }
  };
  // 2026-11 audit: end every sign-in of a staff member (a lost phone, someone who left); their account stays
  const signOutEverywhere = async (u: any) => {
    if (!(await ask({ title: `Sign ${u.name} out on every device?`, message: 'Every phone, computer and browser signed in as them needs their password again. A till that syncs as them stops syncing until someone signs in on it with the internet; nothing on it is lost.', confirmText: 'Sign out everywhere', danger: true }))) return;
    try { await endSessionsOf(syncCfg, u.id); toast(`${u.name} is signed out on every device`); } catch (e: any) { toast(e.message, 'error'); }
  };
  const resetPassword = async (u: any) => {
    const pw = await askText({ title: `New password for ${u.name}`, type: 'password', minLength: 10, confirmText: 'Set password' });
    if (!pw) return;
    const fields = await makePassword(pw);
    update((d: any) => { put(d, 'users', { ...u, ...fields }); audit(d, user, 'Password reset', u.name, branchId); });
    toast('Password updated: they are signed out on their other devices. Tell them their new password.');
  };

  const removeUser = async (u: any) => {
    if (!(await ask({ title: `Delete ${u.name}?`, message: 'They will no longer be able to sign in on any device. Their past sales stay in the records.', confirmText: 'Delete user', danger: true }))) return;
    update((d: any) => { del(d, 'users', u.id); audit(d, user, 'User deleted', u.name, branchId); });
  };

  // roles review (30 Nov 2026, the owner's rule): every switch is available to every role, and only an administrator
  // turns them on or off (the cloud refuses a role change from anyone else)
  const rolesAdmin = user.role === 'admin';
  const defaultsFor = (r: any): any => DEFAULT_ROLES.find((x) => x.id === r.id);
  const sameList = (a: any, b: any) => a.length === b.length && a.every((k: any) => b.includes(k));
  const resetRole = (r: any) => update((d: any) => { put(d, 'roles', { ...defaultsFor(r), permsVersion: PERMS_VERSION }); audit(d, user, 'Role reset to default', r.name, branchId); });
  const saveRole = (e: any) => {
    e.preventDefault();
    if (!rolesAdmin) return toast('Only an administrator changes roles', 'warn');
    const id = roleEdit.id || roleEdit.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!id) return toast('Give the role a name', 'warn');
    if (roleEdit._new && allRoles.some((r) => r.id === id)) return toast('A role with that name exists', 'error');
    update((d: any) => {
      const max = roleEdit.maxDiscount === '' || roleEdit.maxDiscount == null ? null : Math.min(100, Math.max(0, Number(roleEdit.maxDiscount) || 0));
      put(d, 'roles', { id, name: roleEdit.name.trim(), permissions: [...roleEdit.permissions], maxDiscount: max, permsVersion: PERMS_VERSION }); // step 20: discount ceiling
      audit(d, user, roleEdit._new ? 'Role created' : 'Role permissions changed', `${roleEdit.name}: ${roleEdit.permissions.length} permissions`, branchId);
    });
    toast('Role saved. It applies on every device after the next sync.');
    setRoleEdit(null);
  };
  const addIdea = async (x: (typeof ROLE_IDEAS)[number]) => {
    if (!(await ask({ title: `Add the ${x.name} role?`, message: `${ROLE_WORDS[x.id]}. You can change what it may do at any time.`, confirmText: 'Add role' }))) return;
    update((d: any) => { put(d, 'roles', { id: x.id, name: x.name, permissions: [...x.permissions], maxDiscount: null, permsVersion: PERMS_VERSION }); audit(d, user, 'Role created', `${x.name}: ${x.permissions.length} permissions`, branchId); });
    toast(`${x.name} added`);
  };
  const deleteRole = async (r: any) => {
    if (db.users.some((u: any) => hasRole(u, r.id))) return toast(`Some users still have the ${r.name} role`, 'warn');
    if (!(await ask({ title: `Delete the ${r.name} role?`, effects: [`${db.users.filter((u: any) => hasRole(u, r.id)).length} staff have this role`, 'their permissions go with it'], danger: true, confirmText: 'Delete' }))) return;
    update((d: any) => { del(d, 'roles', r.id); audit(d, user, 'Role deleted', r.name, branchId); });
  };

  // everything but Edit sits under the three dots (one button per row, 29 Dec 2026)
  const menu = useContextMenu();
  const userMenu = (u: any) => {
    const other = u.id !== user.id, may = !isAdminRow(u) || user.role === 'admin';
    return [
      !isAdminRow(u) && { label: 'Password', Icon: KeyRound, run: () => resetPassword(u) },
      other && !isAdminRow(u) && { label: u.disabled ? 'Enable' : 'Disable', Icon: u.disabled ? CheckCircle2 : Ban, run: () => update((d: any) => { put(d, 'users', { ...u, disabled: !u.disabled }); audit(d, user, u.disabled ? 'User enabled' : 'User disabled', u.name, branchId); }) },
      other && syncCfg?.key?.startsWith('u.') && may && { label: 'Sign out on every device', Icon: LogOut, run: () => signOutEverywhere(u) },
      u.twoFactor && other && may && { label: 'Reset two-step sign-in (lost phone)', Icon: ShieldCheck, run: () => resetTwoStep(u) },
      other && !isAdminRow(u) && { label: 'Delete', Icon: Trash2, danger: true, run: () => removeUser(u) },
    ].filter(Boolean) as any[];
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Users & Roles</h1><div className="sub">Who can sign in, and what they can do</div></div>
        {tab === 'users'
          ? <button data-act="go" className="btn primary" onClick={() => setEdit({ _new: true, id: uid(), name: '', email: '', username: '', phone: '', whatsapp: '', role: 'cashier', branchId, password: '' })}><UserPlus size={16} />Add user</button>
          : rolesAdmin && <button data-act="go" className="btn primary" onClick={() => setRoleEdit({ _new: true, name: '', permissions: new Set<any>(['pos.sell', 'sales.view', 'shifts', 'customers', 'chat']) })}><Plus size={16} />New role</button>}
      </div>
      <Tabs tabs={[['users', `Users (${db.users.length})`], ['roles', `Roles & permissions (${allRoles.length})`]]} value={tab} onChange={setTab} />

      {tab === 'users' && (
        <DataTable id="users" className="phone-rows" rows={db.users} csv="users" empty="No staff accounts yet. Add each person who uses RxPOS, so their sales and changes carry their name."
          rowProps={(u: any) => ({ className: u.disabled ? 'dim' : undefined })} columns={[
            { id: 'name', label: 'Name', key: 'name', render: (u: any) => <><strong>{u.name}</strong>{u.id === user.id && <span className="badge">you</span>}{u.twoFactor && <span className="badge ok" title="Two-step sign-in is on"><ShieldCheck size={11} />2-step</span>}</> },
            { id: 'email', label: 'Email (sign-in & recovery)', key: 'email' },
            { id: 'phone', label: 'Phone / WhatsApp', key: 'phone', render: (u: any) => <>{u.phone || '—'}{u.whatsapp && u.whatsapp !== u.phone ? <><br /><small className="muted">WA {u.whatsapp}</small></> : null}</> },
            { id: 'role', label: 'Role', sortBy: (u: any) => roleNames(db, roleKey(u)), render: (u: any) => <span className="badge">{roleNames(db, roleKey(u))}</span> },
            ...(db.branches.length > 1 ? [{ id: 'branch', label: 'Branch', sortBy: (u: any) => db.branches.find((b: any) => b.id === u.branchId)?.name || 'Any', render: (u: any) => db.branches.find((b: any) => b.id === u.branchId)?.name || 'Any' }] : []),
            { id: 'status', label: 'Status', sortBy: (u: any) => (u.disabled ? 'Disabled' : 'Active'), render: (u: any) => (u.disabled ? 'Disabled' : 'Active') },
            { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (u: any) => <>
                    {isAdminRow(u) ? <small className="muted">Managed by RxPOS provider</small>
                      : <button data-act="change" className="btn sm ghost" onClick={() => setEdit({ ...u, password: '' })}><Pencil size={14} />Edit</button>}
                    {userMenu(u).length > 0 && <button type="button" className="icon-btn sm row-more" title="More actions" aria-label={`More actions for ${u.name}`} onClick={(e) => menu.open(e, userMenu(u))}><Ellipsis size={16} /></button>}
            </> },
          ]} />
      )}
      {menu.node}

      {tab === 'roles' && rolesAdmin && ROLE_IDEAS.some((x) => !allRoles.some((r) => r.id === x.id)) && (
        <div className="row gap wrap role-ideas"><span className="muted small">Ready-made roles:</span>
          {ROLE_IDEAS.filter((x) => !allRoles.some((r) => r.id === x.id)).map((x) => <button key={x.id} data-act="go" data-idea={x.id} type="button" className="btn sm ghost" title={ROLE_WORDS[x.id]} onClick={() => addIdea(x)}><Plus size={14} />{x.name}</button>)}
        </div>
      )}
      {tab === 'roles' && (
        <div className="branch-grid">
          {allRoles.map((r: any) => (
            <div key={r.id} className="card branch-card">
              <div className="row between"><h3><ShieldCheck size={18} />{r.name}</h3>{r.builtIn && <span className="badge">built-in</span>}</div>
              <p className="muted small">{r.id === 'admin' ? 'Everything, always.' : `${r.permissions.length} permissions${r.maxDiscount != null && r.maxDiscount !== '' ? ` · discounts up to ${r.maxDiscount}%` : ''}`} · {db.users.filter((u: any) => hasRole(u, r.id)).length} user(s)</p>
              {ROLE_WORDS[r.id] && <p className="small">{ROLE_WORDS[r.id]}</p>}
              {rolesAdmin && r.builtIn && r.legacyPerms && !sameList(r.permissions, defaultsFor(r).permissions) && (
                <p className="small notice">Saved before the roles review of 30 Nov 2026. The new default for {r.name} is tighter; Reset to default applies it.</p>
              )}
              {!rolesAdmin && <p className="muted small">Only an administrator changes roles.</p>}
              {rolesAdmin && <div className="row gap">
                {r.id !== 'admin' && <button data-act="change" className="btn sm ghost" onClick={() => setRoleEdit({ ...r, permissions: new Set<any>(r.permissions) })}>Edit permissions</button>}
                <button data-act="go" className="btn sm ghost" title="Copy as a new role" onClick={() => setRoleEdit({ _new: true, name: r.name + ' (copy)', permissions: new Set<any>(r.permissions) })}><Copy size={14} /></button>
                {!r.builtIn && <button data-act="stop" className="btn sm danger" onClick={() => deleteRole(r)}><Trash2 size={14} /></button>}
                {r.builtIn && r.id !== 'admin' && db.roles.some((x: any) => x.id === r.id) && (
                  <button data-act="change" className="btn sm ghost" onClick={() => resetRole(r)}>Reset to default</button>
                )}
              </div>}
            </div>
          ))}
        </div>
      )}

      {edit && (
        <Modal title={edit._new ? 'Add user' : `Edit ${edit.name}`} onClose={() => setEdit(null)}>
          <form onSubmit={saveUser}>
            <div className="form-grid">
              <label className="field"><span>Full name</span><input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
              <label className="field"><span>Email {edit.username?.trim() ? '(optional)' : ''} – signs in and recovers the password</span><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} placeholder="name@example.com" /></label>
              <label className="field"><span>Username (optional) – sign in with this and the pharmacy name, no email needed</span><input value={edit.username || ''} autoCapitalize="none" spellCheck={false} onChange={(e) => setEdit({ ...edit, username: e.target.value })} placeholder="e.g. mary" /></label>
              <label className="field"><span>Phone (SMS recovery)</span><input inputMode="tel" value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} placeholder="07XX XXX XXX" /></label>
              <label className="field"><span>WhatsApp number</span><input inputMode="tel" value={edit.whatsapp || ''} onChange={(e) => setEdit({ ...edit, whatsapp: e.target.value })} placeholder="Same as phone if empty" /></label>
              <label className="field"><span>Role</span>
                <select value={edit.role} disabled={edit.id === user.id} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>{roles(db.users.find((u: any) => u.id === edit.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              {edit.id !== user.id && edit.role !== 'admin' && (
                <fieldset className="field tick-list"><legend>Also works as</legend>
                  <small className="muted">Someone who does two jobs may do everything either role allows.</small>
                  {allRoles.filter((r) => r.id !== 'admin' && r.id !== edit.role).map((r) => <label key={r.id} className="check"><input type="checkbox" checked={(edit.roles || []).includes(r.id)} onChange={(e) => tick('roles', r.id, e.target.checked)} />{r.name}</label>)}
                </fieldset>
              )}
              {db.branches.length > 1 && edit.id !== user.id && edit.role !== 'admin' && (
                <fieldset className="field tick-list"><legend>Works at</legend>
                  <small className="muted">They choose one of these after signing in, and can change nothing at the others. None ticked: any branch.</small>
                  {db.branches.map((b: any) => <label key={b.id} className="check"><input type="checkbox" checked={(edit.branchIds || []).includes(b.id)} onChange={(e) => tick('branchIds', b.id, e.target.checked)} />{b.name}</label>)}
                </fieldset>
              )}
              {db.branches.length > 1 && (
                <label className="field"><span>Home branch</span>
                  <select value={edit.branchId || ''} onChange={(e) => setEdit({ ...edit, branchId: e.target.value })}><option value="">Any branch</option>{db.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              )}
              {edit._new && <label className="field"><span>Password (10+ characters)</span><PasswordInput autoComplete="new-password" required value={edit.password} onChange={(e: any) => setEdit({ ...edit, password: e.target.value })} /></label>}
            </div>
            {edit.phone && normalizePhone(edit.phone).length < 12 && <p className="text-warn small">Check the phone number. It should look like 0772 123 456.</p>}
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button data-act="go" className="btn primary">{edit._new ? 'Add user' : 'Save'}</button></div>
          </form>
        </Modal>
      )}

      {roleEdit && (
        <Modal title={roleEdit._new ? 'New role' : `Permissions – ${roleEdit.name}`} onClose={() => setRoleEdit(null)} wide>
          <form onSubmit={saveRole}>
            <label className="field"><span>Role name</span><input required value={roleEdit.name} onChange={(e) => setRoleEdit({ ...roleEdit, name: e.target.value })} placeholder="e.g. Store keeper" /></label>
            <label className="field"><span>Largest discount this role may give (% of the sale; empty = no limit)</span><input type="number" min="0" max="100" step="any" value={roleEdit.maxDiscount ?? ''} onChange={(e) => setRoleEdit({ ...roleEdit, maxDiscount: e.target.value })} placeholder="no limit" /></label>
            <div className="perm-grid">
              {PERMISSIONS.map(([group, list]) => (
                <div key={group} className="perm-group">
                  <div className="row between"><strong>{group}</strong>
                    <button data-act="plain" type="button" className="btn sm ghost" onClick={() => { const all = list.every(([k]) => roleEdit.permissions.has(k)); const s = new Set<any>(roleEdit.permissions); list.forEach(([k]) => (all ? s.delete(k) : s.add(k))); setRoleEdit({ ...roleEdit, permissions: s }); }}>{list.every(([k]) => roleEdit.permissions.has(k)) ? 'None' : 'All'}</button>
                  </div>
                  {list.map(([k, label]) => (
                    <label key={k} className="field check"><input type="checkbox" checked={roleEdit.permissions.has(k)} onChange={(e) => { const s = new Set<any>(roleEdit.permissions); e.target.checked ? s.add(k) : s.delete(k); setRoleEdit({ ...roleEdit, permissions: s }); }} /><span>{label}</span></label>
                  ))}
                </div>
              ))}
            </div>
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setRoleEdit(null)}>Cancel</button><button data-act="go" className="btn primary">Save role</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
