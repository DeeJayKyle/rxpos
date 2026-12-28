// Dead stock (Reorder → Dead stock): in stock, and neither sold nor delivered for `days` days. 2026-12 audit: a medicine
// with no sale at all used to count as dead even when it came yesterday; it now counts from its last delivery.
import { daysSince } from './dates.ts';

const IN = new Set(['Purchase', 'Opening stock', 'Transfer in']);
const MAIN = 'main';

/** The last day each medicine came in at this branch: from its batches and the stock movements this device holds */
export function lastArrivals(batches: any[], movements: any[], branchId = MAIN) {
  const at = new Map<string, string>();
  const see = (id: string, d: any) => { const v = String(d || ''); if (v && v > (at.get(id) || '')) at.set(id, v); };
  for (const b of batches || []) see(b.productId, b.received);
  for (const m of movements || []) if (Number(m.qty) > 0 && IN.has(m.type) && (m.branchId || MAIN) === branchId) see(m.productId, m.date);
  return at;
}

/** → [{ p, last, arrived, idle, value }], the most money first */
export function deadStock(products: any[], lastSale: Map<string, string>, { batches, movements, branchId, days }: { batches: any[]; movements: any[]; branchId?: string; days: number }) {
  const came = lastArrivals(batches, movements, branchId);
  return products.filter((p: any) => p.stock > 0).map((p: any) => {
    const last = lastSale.get(p.id) || '', arrived = came.get(p.id) || '';
    const from = last > arrived ? last : arrived;
    return { p, last, arrived, idle: from ? daysSince(from) : Infinity, value: p.stock * (p.cost || 0) };
  }).filter((r: any) => r.idle >= days).sort((a: any, b: any) => b.value - a.value);
}
