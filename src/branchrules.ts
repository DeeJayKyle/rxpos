/**
 * Branch rules (1.46): own prices, stock alert levels and opening hours for each branch.
 *
 * Branch prices (1.46, off by default): with Settings → branchPrices on, a medicine can have its own retail price at a
 * branch, kept on the product as `branchPrice: { [branchId]: price }`. The till at that branch charges it; every other
 * branch, wholesale sales and a pack with its own price keep the medicine's usual prices. With the setting off (or no
 * price set for the branch) the usual price is used, so turning it off never loses the prices typed in.
 */
export const branchPricesOn = (settings: any) => !!settings?.branchPrices;

/** the branch's own retail price for this medicine, if one is set (whether or not the setting is on) */
export function branchPriceOf(p: any, branchId: any): number | null {
  const v = Number(p?.branchPrice?.[branchId]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** the retail price the till at `branchId` charges for a medicine */
export function retailAt(p: any, branchId: any, settings: any): number {
  if (branchPricesOn(settings)) {
    const v = branchPriceOf(p, branchId);
    if (v != null) return v;
  }
  return Number(p?.price) || 0;
}

/** the medicine with a branch price set (price > 0) or cleared (price empty, 0 or null); returns a new record */
export function withBranchPrice(p: any, branchId: any, price: any) {
  const next = { ...(p?.branchPrice || {}) };
  const v = Number(price);
  if (price === '' || price == null || !Number.isFinite(v) || v <= 0) delete next[branchId];
  else next[branchId] = v;
  const out = { ...p, branchPrice: next };
  if (!Object.keys(next).length) delete out.branchPrice;
  return out;
}

/** a stable text form of a product's branch prices, for spotting a change */
export const branchPricesKey = (p: any) => JSON.stringify(Object.entries(p?.branchPrice || {}).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v).sort());

/**
 * Stock alert levels per branch (1.46): `branchReorder: { [branchId]: level }` on the medicine. A branch with its own
 * level uses it for low stock, the reorder list and the dashboard; every other branch uses the medicine's usual level.
 */
export function branchReorderOf(p: any, branchId: any): number | null {
  const raw = p?.branchReorder?.[branchId];
  if (raw === '' || raw == null) return null;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : null;
}
export const reorderAt = (p: any, branchId: any) => branchReorderOf(p, branchId) ?? (Number(p?.reorder) || 0);
/** set (a number of 0 or more) or clear (empty) a branch's own alert level; returns a new record */
export function withBranchReorder(p: any, branchId: any, level: any) {
  const next = { ...(p?.branchReorder || {}) };
  const v = Number(level);
  if (level === '' || level == null || !Number.isFinite(v) || v < 0) delete next[branchId];
  else next[branchId] = v;
  const out = { ...p, branchReorder: next };
  if (!Object.keys(next).length) delete out.branchReorder;
  return out;
}
/**
 * A reorder level typed on this branch's screens (Inventory form, table, bulk): it changes this branch's own level when
 * the branch has one, else the medicine's usual level. `stored` is the record as saved (not the branch view).
 */
export function setReorderHere(stored: any, branchId: any, level: number) {
  return branchReorderOf(stored, branchId) != null ? withBranchReorder(stored, branchId, level) : { ...stored, reorder: level };
}

/**
 * Opening hours per branch (1.46): settings.branchHours = { [branchId]: { open: 'HH:MM', close: 'HH:MM' } }. A branch
 * without its own hours closes at the pharmacy's closing time (settings.closingTime), with no opening time.
 */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function hoursOf(settings: any, branchId: any): { open: string; close: string } {
  const own = settings?.branchHours?.[branchId] || {};
  const open = HHMM.test(own.open || '') ? own.open : '';
  const close = HHMM.test(own.close || '') ? own.close : HHMM.test(settings?.closingTime || '') ? settings.closingTime : '';
  return { open, close };
}
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
/** true / false when both times are set (closing after midnight is allowed), null when the hours are not known */
export function openNow(h: { open: string; close: string }, at: Date = new Date()): boolean | null {
  if (!h.open || !h.close || h.open === h.close) return null;
  const n = at.getHours() * 60 + at.getMinutes(), o = mins(h.open), c = mins(h.close);
  return o < c ? n >= o && n < c : n >= o || n < c;
}
/** settings with a branch's hours set (both empty clears them); returns a new settings record */
export function withBranchHours(settings: any, branchId: any, open: string, close: string) {
  const all = { ...(settings?.branchHours || {}) };
  if (!HHMM.test(open || '') && !HHMM.test(close || '')) delete all[branchId];
  else all[branchId] = { open: HHMM.test(open || '') ? open : '', close: HHMM.test(close || '') ? close : '' };
  return { ...settings, branchHours: all };
}
