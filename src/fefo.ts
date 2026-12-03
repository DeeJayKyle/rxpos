// First-expiry-first-out stock allocation (pure, unit-tested — review Phase 1.6/1.8).
import { daysUntil } from './dates.ts';
import type { Batch, Num } from './types.ts';

/** A part of a quantity taken from one batch (batchId null: stock not tracked by batch) */
export type Take = { batchId: string | null; qty: number; batch: string | undefined; expiry?: string | undefined };

/**
 * Split `qty` across batches (already sorted by expiry) and return [{batchId, qty, batch, expiry}].
 * Expired batches are skipped unless allowExpired. Stock not yet recorded is booked against the next SELLABLE
 * batch — never an expired or arbitrary one; if none is sellable it is booked untracked (batchId null).
 */
export function allocate(batches: Batch[], qty: number, { allowExpired = false }: { allowExpired?: boolean } = {}): Take[] {
  const out: Take[] = [];
  let left = qty;
  const ok = (b: Batch): boolean => allowExpired || !b.expiry || daysUntil(b.expiry) >= 0;
  for (const b of batches) {
    if (left <= 0) break;
    if (b.qty <= 0 || !ok(b)) continue;
    const take = Math.min(b.qty, left);
    out.push({ batchId: b.id, qty: take, batch: b.batch, expiry: b.expiry });
    left -= take;
  }
  if (left > 0) {
    const b = batches.find(ok);
    out.push({ batchId: b?.id || null, qty: left, batch: b?.batch || '', expiry: b?.expiry || '' });
  }
  return out;
}

/** step 21: a scanned pack's batch first (when it is there), the others after in their order */
export const preferFirst = (batches: Batch[], batchId: string | null | undefined): Batch[] => (batchId ? [...batches.filter((b) => b.id === batchId), ...batches.filter((b) => b.id !== batchId)] : batches);

/**
 * Stock to REMOVE from a medicine (adjustment "Remove"), starting with the chosen batch: never more than a batch holds, so
 * no batch goes negative while others still hold stock. What the chosen batch doesn't have comes from the medicine's
 * other batches, earliest expiry first. Returns [{batchId, qty}] (qty > 0, to take out; batchId null for stock recorded
 * without a batch). Throws when the medicine doesn't have that much stock in total.
 */
export function removalSplit(batches: Batch[], chosenId: string | null | undefined, qty: Num): Take[] {
  const want = Number(qty) || 0;
  const stocked = batches.filter((b) => b.qty > 0);
  const total = stocked.reduce((a, b) => a + b.qty, 0);
  if (want > total + 1e-9) throw new Error(`Only ${Math.round(total * 100) / 100} in stock: you can't remove ${want}.`);
  const order = [...stocked.filter((b) => b.id === chosenId), ...stocked.filter((b) => b.id !== chosenId)];
  const out: Take[] = [];
  let left = want;
  for (const b of order) {
    if (left <= 0) break;
    const take = Math.min(b.qty, left);
    out.push({ batchId: b.legacy || String(b.id).startsWith('lb-') ? null : b.id, qty: take, batch: b.batch });
    left -= take;
  }
  return out;
}

/**
 * The traffic light of an expiry date (2026-11-13): 'ok' more than 6 months away (green), 'soon' 3–6 months (amber),
 * 'short' under 3 months (amber, stronger), 'expired' (red: blocked from sale), '' when there is no date.
 */
export function expiryLevel(expiry: string | null | undefined, today?: string): '' | 'ok' | 'soon' | 'short' | 'expired' {
  if (!expiry) return '';
  const d = today === undefined ? daysUntil(expiry) : Math.round((Date.parse(expiry) - Date.parse(today)) / 864e5);
  if (!Number.isFinite(d)) return '';
  return d < 0 ? 'expired' : d < 91 ? 'short' : d <= 183 ? 'soon' : 'ok';
}

/**
 * The cost a unit of what a sale line took, from the batches it took it from: each batch keeps the cost of the delivery
 * it came in (the owner's rule, 3 Dec 2026: purchase prices change between deliveries, so a sale's cost is the cost of
 * the stock actually sold, not the latest delivery's). A batch with no cost (stock from before batches) counts at the
 * medicine's cost. costOf: batchId → cost a unit (0/undefined when unknown).
 */
export function allocCost(alloc: { batchId: string | null; qty: Num }[], costOf: (batchId: string | null) => Num | undefined, fallback: Num): number {
  const fb = Number(fallback) || 0;
  let q = 0, v = 0;
  for (const a of alloc || []) {
    const qty = Number(a.qty) || 0, c = Number(costOf(a.batchId)) || 0;
    q += qty; v += qty * (c > 0 ? c : fb);
  }
  return q > 0 ? Math.round((v / q) * 10000) / 10000 : fb;
}

/**
 * A batch's cost a unit after more of the same batch (same number and expiry) is received at another price: the units
 * still in it at their cost and the new units at theirs (the owner's rule, 3 Dec 2026: cost comes from what was paid for
 * the stock). Before, the new units took the old cost. onHand below 0 counts as 0.
 */
export function mixedCost(onHand: Num, oldCost: Num, qty: Num, cost: Num): number {
  const h = Math.max(0, Number(onHand) || 0), q = Number(qty) || 0, o = Number(oldCost) || 0, c = Number(cost) || 0;
  if (!(q > 0) || !(c > 0)) return o;
  if (!(o > 0) || h === 0) return c;
  return Math.round(((h * o + q * c) / (h + q)) * 10000) / 10000;
}
