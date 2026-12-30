// Stock that will expire on this branch's shelf but would sell at another (1.57, Stock Transfers). A suggestion only: a
// person opens the transfer, changes it and sends it. Pure.
import { unitsUsed } from './kits.ts';
import { daysUntil } from './dates.ts';
const num = (v: unknown) => Number(v) || 0;
export const LOOK_DAYS = 120; // batches expiring within this
const TRAVEL = 7; // days to send it and put it on the other shelf

/** Units sold over the last `days` days: `${branch}|${productId}` → n (kits: their medicines) */
export function soldByBranch(sales: any[], days = 60, now = Date.now()) {
  const since = new Date(now - days * 864e5).toISOString(), m = new Map<string, number>();
  for (const s of sales || []) {
    if (s.status === 'refunded' || String(s.date) < since) continue;
    for (const [id, qty] of (s.items || []).flatMap(unitsUsed)) { const k = `${s.branchId || 'main'}|${id}`; m.set(k, (m.get(k) || 0) + num(qty)); }
  }
  return m;
}

/** → [{ p, toId, qty, spare, expiry, days, here, there }], the most units first. here / there: sold a day. */
export function moveBeforeExpiry({ products, batchesOf, branchId, others, stockAt, sales, days = 60, now = Date.now() }: any) {
  const sold = soldByBranch(sales, days, now), out: any[] = [];
  for (const p of products || []) {
    if (!(num(p.stock) > 0)) continue;
    const soon = batchesOf(p.id).filter((b: any) => num(b.qty) > 0 && b.expiry).map((b: any) => ({ qty: num(b.qty), expiry: b.expiry, d: daysUntil(b.expiry) }))
      .filter((b: any) => b.d > TRAVEL && b.d <= LOOK_DAYS).sort((a: any, b: any) => a.d - b.d);
    if (!soon.length) continue;
    const here = num(sold.get(`${branchId}|${p.id}`)) / days;
    // the first batches sell first here too: what is left of each when it expires
    let used = 0, spare = 0;
    for (const b of soon) { const can = Math.max(0, Math.floor(here * b.d) - used); const sells = Math.min(b.qty, can); used += sells; spare += b.qty - sells; }
    if (spare < 1) continue;
    let best: any = null;
    for (const o of others || []) {
      const there = num(sold.get(`${o.id}|${p.id}`)) / days;
      const room = Math.floor(there * (soon[0].d - TRAVEL)) - Math.max(0, num(stockAt(o.id, p.id)));
      if (room > 0 && (!best || room > best.room)) best = { o, there, room };
    }
    if (best) out.push({ p, toId: best.o.id, qty: Math.min(Math.floor(spare), best.room), spare: Math.floor(spare), expiry: soon[0].expiry, days: soon[0].d, here, there: best.there });
  }
  return out.filter((x) => x.qty > 0).sort((a, b) => b.qty * num(b.p.cost || b.p.price) - a.qty * num(a.p.cost || a.p.price));
}
