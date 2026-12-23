// Putting right a batch sold below zero (23 Dec 2026, with src/oversold.ts): two tills sold the last packs of one batch
// while one was offline, so the packs the second client got came from another batch on the shelf. "Reassign batch" says
// so: one new movement gives the units back to the batch below zero, another takes them from the batch they really came
// from. Both are ordinary Adjustments with today's date and the same reference; no sale and no earlier movement is
// touched, and the medicine's total stock stays the same.
const MAIN = 'main';
export const REASSIGN = 'reassign';
const near0 = (n: number) => Math.abs(n) < 1e-9;

/** The batches the units may have come from: in stock and not expired, soonest expiry first. batches: with qty (batchesOf) */
export const reassignTargets = (batches: any[], fromId: string | null, today: string) => batches
  .filter((b) => b.qty > 1e-9 && b.id !== fromId && !(b.legacy && !fromId) && (!b.expiry || b.expiry >= today))
  .sort((a, b) => String(a.expiry || '9999').localeCompare(String(b.expiry || '9999')));

/**
 * The two movements, or an error in words. short: units the batch is below zero (> 0) now; target: the batch chosen.
 * A target that holds less gives what it has; the rest stays on the list for another batch or a stock count.
 */
export function reassignPlan({ productId, fromId, short, target }: { productId: string; fromId: string | null; short: number; target: any }) {
  if (!(short > 1e-9)) return { error: 'This batch is no longer below zero.' };
  if (!target || !(target.qty > 1e-9)) return { error: 'That batch has no stock left.' };
  if (target.id === fromId) return { error: 'Choose another batch.' };
  const qty = Math.min(short, target.qty);
  return { qty, left: short - qty, moves: [{ productId, batchId: fromId, qty }, { productId, batchId: target.legacy ? null : target.id, qty: -qty }] };
}

/** References whose reassign movements cancel out: stock moved between two batches, nothing lost (src/stockcontrol.ts) */
export function balancedReassigns(movements: any[]) {
  const sum = new Map<string, number>();
  for (const m of movements || []) if (m.reason === REASSIGN && m.ref) { const k = `${m.ref}|${m.productId}|${m.branchId || MAIN}`; sum.set(k, (sum.get(k) || 0) + (Number(m.qty) || 0)); }
  return new Set([...sum].filter(([, v]) => near0(v)).map(([k]) => k));
}
export const reassignKey = (m: any) => `${m.ref}|${m.productId}|${m.branchId || MAIN}`;
