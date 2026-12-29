// Settings → Menu: which pages each role sees first (30 Dec 2026), with the menu that role will get beside it, before
// saving. It only tidies: "More pages" and search still list the rest, and nobody gains a page their role can't open.
import { useState } from 'react';
import { useStore } from '../store.tsx';
import { rolesOf, permissionsOf } from '../access.ts';
import { MENU } from '../menupages.ts';
import { shortMenu } from '../landing.ts';
import { officeMenu, firstPages, ALWAYS } from '../sidemenu.ts';

export function RoleMenu({ s, setS, features }: any) {
  const { db } = useStore();
  const roles = rolesOf(db);
  const [role, setRole] = useState(roles.find((r: any) => r.id === 'cashier')?.id || roles[0]?.id);
  const perms = permissionsOf(db, role), can = (p: string) => perms.has(p), hidden = new Set(s.hiddenMenu || []);
  const on = (f: any) => !f || (f === 'cashierDesk' ? features.cashierDesk === true && Object.keys(s.cashierDesk?.branches || {}).length > 0 : f === 'homeDeliveries' ? s.homeDeliveries === true : features[f] !== false);
  const groups = MENU.nav.map((g: any) => ({ ...g, items: g.items.filter(([to, , , , , , perm, feat]: any) => (!perm || [].concat(perm).some(can)) && on(feat) && !hidden.has(to) && (db.branches.length > 1 || !['/branches', '/transfers'].includes(to))) })).filter((g: any) => g.items.length);
  const menu = officeMenu(MENU.fold(groups, can));
  const first = firstPages(role, s), pagesOf = (it: any): string[] => it[8] || [it[0]];
  const isOn = (it: any) => !first || pagesOf(it).some((p) => first.has(p)), always = (it: any) => pagesOf(it).some((p) => ALWAYS.includes(p));
  const name = roles.find((r: any) => r.id === role)?.name || role;
  const save = (list: string[] | null) => { const next = { ...(s.roleMenus || {}) }; if (list) next[role] = list; else delete next[role]; setS({ ...s, roleMenus: next }); };
  const flip = (it: any) => {
    const keep = menu.flatMap((g: any) => g.items).filter((x: any) => (x === it ? !isOn(it) : isOn(x)));
    if (keep.some((x: any) => !always(x))) save(keep.flatMap(pagesOf)); // at least one page stays
  };
  const preview = shortMenu(menu, first, '');
  return (
    <div className="role-menu" data-testid="role-menu">
      <h4>What each role sees first</h4>
      <p className="muted small">Tick the pages a role uses every day. The rest stay under More pages, and nobody gets a page their role can’t open.</p>
      <label className="field"><span>Role</span><select value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <div className="role-menu-cols">
        <div>{menu.map((g: any, i: number) => (
          <fieldset key={g.group || i} className="menu-pick-group"><legend>{g.group || 'Home'}</legend>
            {g.items.map((it: any) => <label key={it[0]} className="check small"><input type="checkbox" checked={isOn(it) || always(it)} disabled={always(it)} onChange={() => flip(it)} /><span>{it[1]}</span></label>)}
          </fieldset>))}</div>
        <aside className="role-preview" aria-label={`The menu ${name} will see`}>
          <small>{name} will see</small>
          {preview.menu.filter((g: any) => g.group !== 'Settings').map((g: any, i: number) => <div key={g.group || i}>{g.group && <b>{g.group}</b>}{g.items.map((it: any) => { const I = it[2]; return <span key={it[0]}><I size={15} aria-hidden="true" />{it[1]}</span>; })}</div>)}
          {preview.hidden > 0 && <em>More pages ({preview.hidden})</em>}
          <div className="role-foot">{preview.menu.filter((g: any) => g.group === 'Settings').flatMap((g: any) => g.items).map((it: any) => <span key={it[0]}>{it[1]}</span>)}</div>
        </aside>
      </div>
      {s.roleMenus?.[role] && <button type="button" data-act="view" className="btn sm ghost" onClick={() => save(null)}>Back to the standard menu for {name}</button>}
    </div>
  );
}
