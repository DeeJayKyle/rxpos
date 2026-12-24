// Short-expiry clearance (23 Dec 2026, Settings → Stock controls, off until switched on): when what a sale line takes
// expires within the chosen days, the till suggests the chosen discount. It only suggests: the price changes when the
// cashier taps the offer, and only if they may change prices, the pharmacy lets every cashier give this offer, or a
// manager approves it with their PIN. The line keeps { clearance: { pct, by } } and the audit log says who gave it.
import { allocate } from './fefo.ts';
import { daysUntil } from './dates.ts';

export type ClearanceRule = { days: number; pct: number; cashiers: boolean };
export const CLEARANCE_DEFAULT = { on: false, days: 45, pct: 15, cashiers: false };

/** The rule in force, or null when it is off or makes no sense */
export function clearanceRule(settings: any): ClearanceRule | null {
  const c = settings?.clearance;
  if (!c?.on) return null;
  const days = Math.round(Number(c.days ?? CLEARANCE_DEFAULT.days)), pct = Number(c.pct ?? CLEARANCE_DEFAULT.pct);
  return days >= 1 && days <= 365 && pct > 0 && pct < 100 ? { days, pct, cashiers: !!c.cashiers } : null;
}

/**
 * The offer for what a line takes from stock (its batch split): { short, all, days, pct } or null. short: units that
 * expire within the rule's days; all: is that the whole line? Only then is the price offered, because a line has one
 * price and units with a long expiry are not reduced. An expired batch is never an offer.
 */
export function clearanceFor(rule: ClearanceRule | null, takes: { qty: number; expiry?: string | undefined }[]) {
  if (!rule) return null;
  let short = 0, qty = 0, days = Infinity;
  for (const t of takes) {
    qty += t.qty;
    const d = t.expiry ? daysUntil(t.expiry) : Infinity;
    if (d < 0) return null;
    if (d <= rule.days) { short += t.qty; days = Math.min(days, d); }
  }
  return short > 0 ? { short, all: short >= qty, days, pct: rule.pct } : null;
}

/** The unit price after the offer: never below what the stock cost, never above the price now */
export const clearancePrice = (price: number, cost: number, pct: number) => Math.min(price, Math.max(Number(cost) || 0, Math.round(price * (1 - pct / 100) * 100) / 100));

/**
 * What each line of the basket takes, batch by batch, as it will be sold (src/fefo.ts): Map of line id → takes. A
 * batch used by one line is not offered to the next, as at checkout. Kits are left out (they show their parts).
 */
export function basketSplit(cart: any[], batchesFor: (line: any) => any[]) {
  const used = new Map<string, number>(), out = new Map<string, ReturnType<typeof allocate>>();
  for (const l of cart) {
    if (l.kit || !(l.qty > 0)) continue;
    const takes = allocate(batchesFor(l).map((b) => ({ ...b, qty: b.qty - (used.get(b.id) || 0) })), l.qty, { allowExpired: !!l.allowExpired });
    for (const t of takes) if (t.batchId) used.set(t.batchId, (used.get(t.batchId) || 0) + t.qty);
    out.set(l.id, takes);
  }
  return out;
}
