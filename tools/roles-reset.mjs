// Roles at each pharmacy, and a reset of the built-in roles to the defaults of the roles review (30 Nov 2026).
//   RXPOS_API=https://api.rxposug.com OWNER_KEY=… node tools/roles-reset.mjs [tenant-slug…]
// Reading only, unless APPLY=yes. The owner's law (CLAUDE.md, worker/ownerlaw.ts): APPLY=yes and OWNER_APPROVED=yes
// are set only after the owner saw this exact list and said yes. A reset writes, for each built-in role a pharmacy
// saved (Manager, Pharmacist, Dispenser, Cashier), the 1.32.0 default: its name, its switches, no discount limit.
// Built-in roles the pharmacy never saved already follow the defaults and are not written. The pharmacy's own roles
// are listed and never changed. Each reset is said in the pharmacy's audit log.
import { pathToFileURL } from 'node:url';
import { fetchAll } from './stock-audit.mjs';
import { DEFAULT_ROLES, PERMS_VERSION, upgradeRole } from '../src/access.ts';

const parse = (r) => { try { return typeof r.rec === 'string' ? JSON.parse(r.rec) : r.rec; } catch { return null; } };

/** One pharmacy's roles and what a reset changes. rows: the pharmacy's records (live, not deleted) → plan */
export function planRolesReset(rows) {
  const roles = [], users = [];
  for (const r of rows) {
    if (r.deleted || r.rec == null) continue;
    const rec = parse(r);
    if (!rec) continue;
    if (r.t === 'roles') roles.push({ ...rec, id: rec.id ?? r.id });
    if (r.t === 'users' && !rec.disabled) users.push(rec);
  }
  const staff = (id) => users.filter((u) => u.role === id).map((u) => u.name || u.email || '?');
  const builtIn = [], own = [];
  for (const d of DEFAULT_ROLES) {
    if (d.id === 'admin') continue;
    const saved = roles.find((r) => r.id === d.id);
    const now = saved ? upgradeRole(saved).permissions : d.permissions; // what the role can do today (as the app reads it)
    const gain = d.permissions.filter((p) => !now.includes(p)), lose = now.filter((p) => !d.permissions.includes(p));
    const renamed = !!saved && !!saved.name && saved.name !== d.name;
    const limit = saved?.maxDiscount != null && saved.maxDiscount !== '' ? Number(saved.maxDiscount) : null;
    builtIn.push({ id: d.id, name: d.name, savedName: saved?.name || d.name, saved: !!saved, staff: staff(d.id), gain, lose, renamed, limit,
      write: !!saved && (gain.length > 0 || lose.length > 0 || renamed || limit != null || Number(saved.permsVersion) < PERMS_VERSION || saved.permsVersion == null) });
  }
  for (const r of roles) if (!DEFAULT_ROLES.some((d) => d.id === r.id)) own.push({ id: r.id, name: r.name || r.id, staff: staff(r.id), permissions: upgradeRole(r).permissions });
  return { builtIn, own, records: builtIn.filter((b) => b.write).map((b) => ({ t: 'roles', id: b.id, rec: { ...DEFAULT_ROLES.find((d) => d.id === b.id), maxDiscount: null, permsVersion: PERMS_VERSION } })) };
}

export function formatPlan(title, plan, apply) {
  const out = [`\n### ${title}: roles — ${apply ? 'RESETTING' : 'dry run (nothing written)'}`];
  for (const b of plan.builtIn) {
    const who = b.staff.length ? `${b.staff.length} staff: ${b.staff.join(', ')}` : 'no staff';
    if (!b.saved) { out.push(`  ${b.name}: already the default (never edited) · ${who}`); continue; }
    if (!b.write) { out.push(`  ${b.name}: saved, same as the default · ${who}`); continue; }
    out.push(`  ${b.savedName}${b.renamed ? ` → ${b.name}` : ''}: RESET · ${who}`);
    if (b.lose.length) out.push(`      loses: ${b.lose.join(', ')}`);
    if (b.gain.length) out.push(`      gains: ${b.gain.join(', ')}`);
    if (b.limit != null) out.push(`      discount limit ${b.limit}% → none`);
  }
  for (const r of plan.own) out.push(`  ${r.name} (the pharmacy's own role, not changed) · ${r.staff.length} staff${r.staff.length ? ': ' + r.staff.join(', ') : ''} · ${r.permissions.join(', ')}`);
  out.push(`  ${plan.records.length} role record(s) to write`);
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const only = process.argv.slice(2);
  const APPLY = process.env.APPLY === 'yes';
  const API = (process.env.RXPOS_API || 'https://api.rxposug.com').replace(/\/+$/, '');
  const data = await fetchAll();
  for (const t of data.tenants) {
    if (only.length ? !only.includes(t.slug) && !only.includes(t.id) : false) continue;
    const plan = planRolesReset(data.rows.filter((r) => r.tenant === t.id && (r.t === 'roles' || r.t === 'users')));
    console.log(formatPlan(`${t.name} (/${t.slug || t.id})`, plan, APPLY));
    if (!APPLY || !plan.records.length) continue;
    const records = [...plan.records, { t: 'audit', id: 'roles-reset-' + Date.now().toString(36), rec: { date: new Date().toISOString(), user: 'RxPOS owner', action: 'Role reset to default', branchId: 'main',
      details: `On the owner's approval: ${plan.builtIn.filter((b) => b.write).map((b) => b.name).join(', ')} reset to the defaults of 30 Nov 2026`.slice(0, 2000) } }];
    const r = await fetch(`${API}/api/owner/tenants/${t.id}/records`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OWNER_KEY, ...(process.env.OWNER_APPROVED === 'yes' ? { 'X-Owner-Approved': 'yes' } : {}) }, body: JSON.stringify({ records }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    console.log(`  written: ${j.written}`);
  }
}
