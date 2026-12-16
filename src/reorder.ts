// Automatic reorder levels from real consumption:
//   reorder level = average daily sales over the period × (supplier lead time + safety days)
// Only medicines that sold in the period are changed. Runs weekly (Settings → Receipts & stock) or on demand (Reorder page).
import { useEffect } from 'react';
import { useStore, putMany, whenQuiet, audit, now, MAIN_BRANCH, BASE_AT } from './store.tsx';
import { unitsUsed } from './kits.ts';
import { setReorderHere } from './branchrules.ts';

export const reorderSettings = (s: Record<string, any> = {}) => ({
  days: Number(s.autoReorderDays) || 30,
  lead: Number(s.leadDays) || 7,
  safety: Number(s.safetyDays ?? 7),
  on: s.autoReorder !== false,
});

/** → [{ p, sold, perDay, level }] for medicines whose level should change */
export function computeReorderLevels(db: any, products: any, settings: any, branchId = MAIN_BRANCH) {
  const { days, lead, safety } = reorderSettings(settings);
  const since = Date.now() - days * 864e5;
  const sold = new Map();
  for (const s of db.sales) {
    if (s.status === 'refunded' || (s.branchId || MAIN_BRANCH) !== branchId || new Date(s.date).getTime() < since) continue;
    for (const [id, qty] of s.items.flatMap(unitsUsed)) sold.set(id, (sold.get(id) || 0) + qty); // a kit: its medicines
  }
  const out = [];
  for (const p of products) {
    const n = sold.get(p.id);
    if (!n) continue;
    const perDay = n / days;
    const level = Math.max(1, Math.ceil(perDay * (lead + safety)));
    if (level !== Number(p.reorder || 0)) out.push({ p, sold: n, perDay, level });
  }
  return out.sort((a, b) => b.perDay - a.perDay);
}

export function applyReorderLevels(update: (arg0: (d: any) => void) => void, user: any, branchId: string | undefined, changes: any[], auto = false) {
  if (!changes.length) return;
  update((d) => {
    const byId = new Map(d.products.map((x: any) => [x.id, x]));
    putMany(d, 'products', changes.map((c) => byId.get(c.p.id)).map((cur: any, k: any) => cur && setReorderHere(cur, branchId || MAIN_BRANCH, changes[k].level)).filter(Boolean));
    d.settings = { ...d.settings, autoReorderAt: now(), updatedAt: now() };
    audit(d, user, auto ? 'Reorder levels updated automatically' : 'Reorder levels updated from sales', `${changes.length} medicines`, branchId);
  });
}

/** Once a week, on a device used by someone allowed to manage medicines */
export function AutoReorder() {
  const { db, products, update, user, branchId, can, syncCfg }: any = useStore();
  useEffect(() => {
    const cfg = reorderSettings(db.settings);
    if (!cfg.on || !can('medicines.manage')) return;
    // Not before this device has the pharmacy: on the web (which downloads everything on every visit) it used to stamp
    // the blank default settings as newer than the pharmacy's own, so the web showed "My Pharmacy" and the cloud refused
    // the defaults it then sent ("Needs attention").
    if (!syncCfg?.lastSync || !db.settings.updatedAt || db.settings.updatedAt === BASE_AT) return;
    const last = db.settings.autoReorderAt ? new Date(db.settings.autoReorderAt).getTime() : 0;
    if (Date.now() - last < 7 * 864e5) return;
    // after the first sync has settled, and only in a quiet moment (it goes through every sale)
    let gone = false;
    const t = setTimeout(async () => {
      await whenQuiet();
      if (gone) return;
      const changes = computeReorderLevels(db, products, db.settings, branchId);
      if (changes.length) applyReorderLevels(update, user, branchId, changes, true);
      else update((d: any) => { d.settings = { ...d.settings, autoReorderAt: now(), updatedAt: now() }; });
    }, 20000);
    return () => { gone = true; clearTimeout(t); };
  }, [db.settings.autoReorderAt, db.settings.autoReorder, db.settings.updatedAt, !!syncCfg?.lastSync]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
