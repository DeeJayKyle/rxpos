// Automatic reorder levels from real consumption:
//   reorder level = average daily sales over the period × (supplier lead time + safety days)
// Only medicines that sold in the period are changed. Offered weekly (Settings → Receipts & stock) or on demand on the Reorder page; a person approves them.
import { useMemo } from 'react';
import { useStore, putMany, audit, now, MAIN_BRANCH } from './store.tsx';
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

export function applyReorderLevels(update: (arg0: (d: any) => void) => void, user: any, branchId: string | undefined, changes: any[]) {
  if (!changes.length) return;
  update((d) => {
    const byId = new Map(d.products.map((x: any) => [x.id, x]));
    putMany(d, 'products', changes.map((c) => byId.get(c.p.id)).map((cur: any, k: any) => cur && setReorderHere(cur, branchId || MAIN_BRANCH, changes[k].level)).filter(Boolean));
    d.settings = { ...d.settings, autoReorderAt: now(), updatedAt: now() };
    audit(d, user, 'Reorder levels updated from sales', `${changes.length} medicines`, branchId);
  });
}

/** Does this device hold every sale of the last `days` days? (a device with recent history only may not) */
export const holdsDays = (db: any, days: number, nowMs = Date.now()) => !db?._window?.W || String(db._window.W) <= new Date(nowMs - days * 864e5).toISOString();

/** The weekly run changes a level only when it moved enough to matter (over 1 and over 10%): sales between two devices'
 *  runs used to nudge levels up and down and fill the audit log */
export const worthChanging = (c: any) => { const now = Number(c.p.reorder || 0); return Math.abs(c.level - now) > Math.max(1, now * 0.1); };

/** 1.57: once a week the levels that moved enough are offered, and nothing changes until someone allowed to manage
 *  medicines approves them (before, a device changed them by itself). → the changes waiting, or [] */
export function useLevelsDue(): any[] {
  const { db, products, branchId, can }: any = useStore();
  const cfg = reorderSettings(db.settings), last = db.settings.autoReorderAt ? new Date(db.settings.autoReorderAt).getTime() : 0;
  // 2026-12 audit: a browser that keeps two months would work out levels for 90 days from part of the sales, too low
  const due = cfg.on && can('medicines.manage') && holdsDays(db, cfg.days) && Date.now() - last >= 7 * 864e5;
  return useMemo(() => (due ? computeReorderLevels(db, products, db.settings, branchId).filter(worthChanging) : []), [due, db.sales, products, db.settings, branchId]); // eslint-disable-line react-hooks/exhaustive-deps
}
/** Looked at, nothing to change: asked again in a week */
export const levelsSeen = (update: any) => update((d: any) => { d.settings = { ...d.settings, autoReorderAt: now(), updatedAt: now() }; });
