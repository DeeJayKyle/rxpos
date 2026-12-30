// A delivery whose stock never went in (Pharmcare, 11 Dec 2026): GRN-MAI-05-000008 and -000009 reached the cloud as
// delivery records, but none of their Purchase stock lines, batches, costs or "Stock received" audit entry did, so the
// medicines stayed out of stock, Inventory value and the daily stock sheet. Editing the delivery could not mend it:
// an edit only moves the difference when a quantity changes. This finds such lines and puts their stock in, the way
// receiving would have, once a person who may receive stock has seen the lines and said yes. Pure: no React, no store.

/** The movement types that put a delivery's stock in (receiving) or correct it (an edit) */
const DELIVERY_MOVES = new Set(['Purchase', 'Purchase edit']);
/** Stock changed by hand (src/stockcontrol.ts) */
const HAND_MOVES = new Set(['Adjustment', 'Inventory edit', 'Stock count']);
const n = (x: unknown) => Number(x) || 0;

/** The refs a delivery's stock lines carry: receiving writes the invoice number (or the GRN when there is none), an edit the GRN */
export const deliveryRefs = (p: any) => new Set([p?.invoice, p?.number].map((x) => String(x ?? '').trim()).filter(Boolean));

/**
 * The delivery's lines whose stock is not (or not all) in: [{ n, productId, name, qty (missing), cost, batch, expiry }].
 * Counted per medicine against the delivery's own Purchase / Purchase edit movements, so a line edited down, or two
 * lines of one medicine, are judged on their total. A receiving line into the delivery's own batch counts whatever its
 * ref: correcting the invoice number of a delivery leaves its stock lines with the old number (29 Dec 2026).
 * Skipped: imported deliveries (their stock came with the import) and ones a person marked as right (stockChecked).
 */
export function missingStock(purchase: any, movements: any[]) {
  if (!purchase || purchase.imported || purchase.stockChecked) return [];
  const refs = deliveryRefs(purchase);
  const branch = purchase.branchId || 'main';
  const lots = new Set((purchase.items || []).filter((i: any) => i?.batchId).map((i: any) => `${i.productId}|${i.batchId}`));
  const inStock = new Map<string, number>();
  for (const m of movements || []) {
    if (!DELIVERY_MOVES.has(m?.type) || (m.branchId || 'main') !== branch) continue;
    if (!refs.has(String(m.ref ?? '').trim()) && !(m.type === 'Purchase' && lots.has(`${m.productId}|${m.batchId}`))) continue;
    inStock.set(m.productId, (inStock.get(m.productId) || 0) + n(m.qty));
  }
  const out: any[] = [];
  (purchase.items || []).forEach((i: any, k: number) => {
    const want = n(i?.qty);
    if (!i?.productId || want <= 0) return;
    const have = Math.max(0, inStock.get(i.productId) || 0);
    const short = Math.round((want - Math.min(want, have)) * 1e6) / 1e6;
    inStock.set(i.productId, Math.max(0, have - want)); // the next line of the same medicine gets what is left
    if (short > 0) out.push({ n: k, productId: i.productId, name: i.name, qty: short, cost: n(i.cost), batch: String(i.batch ?? '').trim(), expiry: i.expiry || '' });
  });
  return out;
}

/**
 * The deliveries on this device whose stock never went in: Map id → lines. A device that keeps recent history (window
 * start W) still holds older deliveries that are not paid, but not their stock lines, so those are never judged here:
 * they would all look as if their stock was missing, and putting it back would count it twice.
 */
export function deliveriesMissing(purchases: any[], movements: any[], W = '') {
  const moves = (movements || []).filter((m) => DELIVERY_MOVES.has(m?.type));
  const out = new Map<string, any[]>();
  for (const p of purchases || []) {
    if (W && !(String(p.date || '') >= W.slice(0, 10))) continue;
    const lines = missingStock(p, moves);
    if (lines.length) out.set(p.id, lines);
  }
  return out;
}

/** The missing medicines whose stock was raised by hand since the delivery (a count, an adjustment, an edit): they may be in already */
export function raisedSince(purchase: any, lines: any[], movements: any[]) {
  const ids = new Set(lines.map((l) => l.productId)), branch = purchase.branchId || 'main', from = String(purchase.date || '');
  const raised = new Set<string>();
  for (const m of movements || []) if (ids.has(m?.productId) && n(m.qty) > 0 && HAND_MOVES.has(m.type) && (m.branchId || 'main') === branch && String(m.date || '') >= from) raised.add(m.productId);
  return lines.filter((l) => raised.has(l.productId));
}

/** The id of a restored stock line: the same on every device, so two tills putting the same stock back add it once */
export const restoreId = (purchase: any, line: any) => `stockback-${purchase.id}-${line.n}-${line.qty}`;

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

/**
 * Everything this device holds, queued to be sent again (after the cloud was restored, or a first link). A delivery goes
 * as ONE action with its batches and stock lines, those first: they used to go table by table, so a browser closed part-way
 * left the cloud with deliveries whose stock never went in (Pharmcare, 11 Dec 2026). → [{ ch, txn }]
 */
export function resendOrder(changes: any[], txnId: () => string = () => crypto.randomUUID()) {
  const batch = new Map<string, any>(), lines = new Map<string, any[]>(), byId = new Map<string, any>();
  for (const ch of changes) {
    if (ch.deleted) continue;
    if (ch.t === 'batches') batch.set(String(ch.id), ch);
    if (ch.t !== 'movements' || (ch.rec?.type !== 'Purchase' && ch.rec?.type !== 'Purchase edit')) continue;
    byId.set(String(ch.id), ch);
    for (const k of new Set([`ref|${String(ch.rec.ref ?? '').trim()}`, `lot|${ch.rec.productId}|${ch.rec.batchId}`])) lines.set(k, [...(lines.get(k) || []), ch]);
  }
  const used = new Set<any>(), out: { ch: any; txn: string }[] = [];
  for (const p of changes) {
    if (p.t !== 'purchases' || p.deleted) continue;
    const mine: any[] = [], add = (ch: any) => { if (ch && !used.has(ch)) { used.add(ch); mine.push(ch); } };
    const moves = [...(p.rec?.stockIds || []).map((id: any) => byId.get(String(id))), ...[...deliveryRefs(p.rec)].flatMap((r) => lines.get(`ref|${r}`) || []),
      ...(p.rec?.items || []).flatMap((i: any) => (i?.batchId ? lines.get(`lot|${i.productId}|${i.batchId}`) || [] : []))].filter(Boolean);
    for (const i of p.rec?.items || []) if (i?.batchId) add(batch.get(String(i.batchId)));
    for (const m of moves) { add(batch.get(String(m.rec.batchId))); add(m); }
    add(p);
    const txn = txnId();
    out.push(...mine.map((ch) => ({ ch, txn })));
  }
  for (const ch of changes) if (!used.has(ch)) out.push({ ch, txn: txnId() });
  return out;
}
