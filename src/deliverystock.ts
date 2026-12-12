// A delivery whose stock never went in (Pharmcare, 11 Dec 2026): GRN-MAI-05-000008 and -000009 reached the cloud as
// delivery records, but none of their Purchase stock lines, batches, costs or "Stock received" audit entry did, so the
// medicines stayed out of stock, Inventory value and the daily stock sheet. Editing the delivery could not mend it:
// an edit only moves the difference when a quantity changes. This finds such lines and puts their stock in, the way
// receiving would have, once a person who may receive stock has seen the lines and said yes. Pure: no React, no store.

/** The movement types that put a delivery's stock in (receiving) or correct it (an edit) */
const DELIVERY_MOVES = new Set(['Purchase', 'Purchase edit']);
const n = (x: unknown) => Number(x) || 0;

/** The refs a delivery's stock lines carry: receiving writes the invoice number (or the GRN when there is none), an edit the GRN */
export const deliveryRefs = (p: any) => new Set([p?.invoice, p?.number].map((x) => String(x ?? '').trim()).filter(Boolean));

/**
 * The delivery's lines whose stock is not (or not all) in: [{ n, productId, name, qty (missing), cost, batch, expiry }].
 * Counted per medicine against the delivery's own Purchase / Purchase edit movements, so a line edited down, or two
 * lines of one medicine, are judged on their total. Imported deliveries (their stock came with the import) are skipped.
 */
export function missingStock(purchase: any, movements: any[]) {
  if (!purchase || purchase.imported) return [];
  const refs = deliveryRefs(purchase);
  const branch = purchase.branchId || 'main';
  const inStock = new Map<string, number>();
  for (const m of movements || []) {
    if (!DELIVERY_MOVES.has(m?.type) || !refs.has(String(m.ref ?? '').trim()) || (m.branchId || 'main') !== branch) continue;
    inStock.set(m.productId, (inStock.get(m.productId) || 0) + n(m.qty));
  }
  const out: any[] = [];
  (purchase.items || []).forEach((i: any, k: number) => {
    const want = n(i.qty);
    if (!i?.productId || want <= 0) return;
    const have = Math.max(0, inStock.get(i.productId) || 0);
    const short = Math.min(want, want - have);
    inStock.set(i.productId, Math.max(0, have - want)); // the next line of the same medicine gets what is left
    if (short > 0) out.push({ n: k, productId: i.productId, name: i.name, qty: short, cost: n(i.cost), batch: String(i.batch ?? '').trim(), expiry: i.expiry || '' });
  });
  return out;
}

/** The value of the missing stock at the delivery's costs */
export const missingValue = (lines: any[]) => lines.reduce((a, l) => a + l.qty * l.cost, 0);

/**
 * The time the restored stock is recorded at: the delivery's own day, so the stock and the daily stock sheet show it
 * on the day it was received. Today's delivery: now. An earlier one: noon of its day in the pharmacy's time (Uganda).
 */
export function restoreTime(purchaseDate: string, nowIso: string, todayDay: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(purchaseDate || '')) || purchaseDate >= todayDay) return nowIso;
  return new Date(Date.parse(purchaseDate + 'T12:00:00+03:00')).toISOString();
}
