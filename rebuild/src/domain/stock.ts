// Stock as a ledger of movements (ADR-0001 §3, brief §4). Stock is never stored as a number: it is the sum of
// movements per product and batch. These are the existing app's rules (worker/policy.js MOVEMENT_RULES,
// movementSignOk; src/fefo.js allocate), typed and made independent of the device clock.

import type { Micro } from './money.ts';
import type { Permission } from './permissions.ts';

export const MOVEMENT_TYPES = [
  'Sale', 'Sale edit', 'Refund', 'Purchase', 'Purchase edit', 'Opening stock', 'Inventory edit', 'Expired write-off',
  'Stock count', 'Adjustment', 'Unit change', 'Supplier return', 'Transfer in', 'Transfer out',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Who may record each movement type (worker/policy.js MOVEMENT_RULES); any one is enough */
export const MOVEMENT_PERMISSIONS: Readonly<Record<MovementType, readonly Permission[]>> = {
  Sale: ['pos.sell', 'pos.wholesale'],
  'Sale edit': ['sales.edit'],
  Refund: ['sales.refund'],
  Purchase: ['stock.receive'],
  'Purchase edit': ['purchases.edit'],
  'Opening stock': ['medicines.manage', 'stock.receive', 'inventory.edit'],
  'Inventory edit': ['inventory.edit'],
  'Expired write-off': ['stock.adjust'],
  'Stock count': ['stock.adjust'],
  Adjustment: ['stock.adjust'],
  'Unit change': ['stock.adjust'],
  'Supplier return': ['stock.receive', 'stock.adjust'],
  'Transfer in': ['transfers'],
  'Transfer out': ['transfers'],
};

/** Movement types that need a written reason (brief §6: adjustments and counts need reasons) */
export const NEEDS_REASON: ReadonlySet<MovementType> = new Set(['Adjustment', 'Expired write-off', 'Stock count', 'Inventory edit']);

export interface Movement {
  id: string;
  type: MovementType;
  productId: string;
  /** null: stock recorded without a batch */
  batchId: string | null;
  branchId: string;
  /** signed: negative takes stock out */
  qty: Micro;
  at: string;
  by: string;
  /** the sale, purchase, count or transfer it belongs to */
  ref?: string;
  reason?: string;
}

export type MovementProblem = 'unknown-type' | 'zero-qty' | 'wrong-sign' | 'reason-missing' | 'not-integer';

/** A movement's own consistency, before permissions. Sale takes out, Refund puts back (movementSignOk). */
export function checkMovement(m: Pick<Movement, 'type' | 'qty' | 'reason'>): MovementProblem | null {
  if (!(MOVEMENT_TYPES as readonly string[]).includes(m.type)) return 'unknown-type';
  if (!Number.isSafeInteger(m.qty)) return 'not-integer';
  if (m.qty === 0) return 'zero-qty';
  if (m.type === 'Sale' && m.qty > 0) return 'wrong-sign';
  if (m.type === 'Refund' && m.qty < 0) return 'wrong-sign';
  if (NEEDS_REASON.has(m.type) && !m.reason?.trim()) return 'reason-missing';
  return null;
}

export const mayRecord = (type: MovementType, can: (p: Permission) => boolean): boolean => MOVEMENT_PERMISSIONS[type].some(can);

/** Stock per batch (key: batchId, or '' for unbatched) for one product at one branch */
export function stockByBatch(movements: Iterable<Movement>, productId: string, branchId: string): Map<string, Micro> {
  const out = new Map<string, number>();
  for (const m of movements) {
    if (m.productId !== productId || m.branchId !== branchId) continue;
    const k = m.batchId ?? '';
    out.set(k, (out.get(k) ?? 0) + m.qty);
  }
  return out as Map<string, Micro>;
}

export interface BatchStock {
  id: string;
  batch: string;
  /** YYYY-MM-DD, or '' when unknown */
  expiry: string;
  qty: Micro;
}

/** Whole days from `today` to `expiry` (both YYYY-MM-DD, calendar days, no time zone involved) */
export function daysBetween(today: string, expiry: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+expiry.slice(0, 4), +expiry.slice(5, 7) - 1, +expiry.slice(8, 10));
  return Math.round((b - a) / 864e5);
}

/** A batch may be sold on `today` when it has no expiry or expires today or later (src/fefo.js) */
export const sellable = (b: Pick<BatchStock, 'expiry'>, today: string): boolean => !b.expiry || daysBetween(today, b.expiry) >= 0;

export interface Allocation { batchId: string | null; qty: Micro; batch: string; expiry: string }

/**
 * First-expiry-first-out: split `qty` across `batches` (sorted by expiry by the caller, as today). Expired batches are
 * skipped unless allowExpired. What no batch holds is booked against the first sellable batch (stock goes negative
 * there and the oversold check flags it), or unbatched when none is sellable. Same results as src/fefo.js allocate.
 */
export function allocateFefo(batches: readonly BatchStock[], qty: Micro, today: string, allowExpired = false): Allocation[] {
  const ok = (b: BatchStock) => allowExpired || sellable(b, today);
  const out: Allocation[] = [];
  let left: number = qty;
  for (const b of batches) {
    if (left <= 0) break;
    if (b.qty <= 0 || !ok(b)) continue;
    const take = Math.min(b.qty, left);
    out.push({ batchId: b.id, qty: take as Micro, batch: b.batch, expiry: b.expiry });
    left -= take;
  }
  if (left > 0) {
    const b = batches.find(ok);
    out.push({ batchId: b?.id ?? null, qty: left as Micro, batch: b?.batch ?? '', expiry: b?.expiry ?? '' });
  }
  return out;
}

/** Expiry traffic light (src/fefo.js expiryLevel): > 6 months ok, 3–6 soon, < 3 short, past expired */
export function expiryLevel(expiry: string, today: string): '' | 'ok' | 'soon' | 'short' | 'expired' {
  if (!/^\d{4}-\d{2}-\d{2}/.test(expiry)) return '';
  const d = daysBetween(today, expiry);
  return d < 0 ? 'expired' : d < 91 ? 'short' : d <= 183 ? 'soon' : 'ok';
}
