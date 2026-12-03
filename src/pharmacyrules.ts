// The pharmacy's pure rules that used to sit inside store.tsx: selling price from cost and markup, low stock and
// expiry alerts, what a client or supplier owes, each supplier's last price, CSV export and phone numbers.
// No React and no storage here, so each rule can be tested on its own; store.tsx re-exports them unchanged.
import { daysUntil } from './dates.ts';
import { clientOwes } from './insurance.ts';
import { windowSums } from './balances.ts';
import { pointsEntries } from './loyalty.ts';
import type { Batch, Db, Product, Row } from './types.ts';

/** A supplier's last price for one medicine (supplierPrices) */
export type SupplierPrice = { supplierId: string; supplierName?: string; cost: number; date: string };

// ---------- pricing ----------
/** Selling price from a cost and a markup (%), rounded to the nearest unit or up to the pharmacy's price step (e.g. 50) */
export function markupPrice(cost: unknown, markup: unknown, step: unknown = 0): number {
  const raw = (Number(cost) || 0) * (1 + (Number(markup) || 0) / 100);
  if (!(raw > 0)) return 0;
  const st = Number(step) || 0;
  return st > 1 ? Math.ceil(raw / st) * st : Math.round(raw);
}
// ---------- stock alerts: only medicines actually in stock count ----------
/** Low stock: in stock, but at or below its reorder level (never-stocked medicines are not "low") */
export const isLowStock = (p: Product): boolean => p.stock > 0 && p.reorder > 0 && p.stock <= p.reorder;
/** Every batch with stock left that expires within `warn` days (soon) or has expired (expired) */
export function expiryBatches(products: Product[], batchesOf: (productId: string) => Batch[], warn: number) {
  const soon = [], expired = [];
  for (const p of products) {
    if (!(p.stock > 0)) continue;
    for (const b of batchesOf(p.id)) {
      if (!(b.qty > 0) || !b.expiry) continue;
      const days = daysUntil(b.expiry);
      if (days < 0) expired.push({ ...b, p, days });
      else if (days <= warn) soon.push({ ...b, p, days });
    }
  }
  const byExpiry = (a: any, b: any) => a.expiry.localeCompare(b.expiry);
  return { soon: soon.sort(byExpiry), expired: expired.sort(byExpiry) };
}
/** Number of different medicines with stock expiring soon / already expired */
export const expiryCounts = (products: Product[], batchesOf: (productId: string) => Batch[], warn: number) => {
  const { soon, expired } = expiryBatches(products, batchesOf, warn);
  return { soon: new Set<any>(soon.map((b) => b.p.id)).size, expired: new Set<any>(expired.map((b) => b.p.id)).size, soonBatches: soon, expiredBatches: expired };
};

export function toCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  // never a formula: text starting with = + - @, a tab or a carriage return is opened by a spreadsheet as a formula
  // (CSV injection), so it gets a leading ' like worker/reports.ts does. Numbers (a refund's -500) stay numbers.
  const safe = (v: any) => (typeof v !== 'number' && /^[=+\-@\t\r]/.test(String(v ?? '')) ? "'" + v : String(v ?? ''));
  const esc = (v: any) => `"${safe(v).replace(/"/g, '""')}"`;
  return [cols.join(','), ...rows.map((r: any) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

/** What each supplier last charged for each medicine: productId → [{ supplierId, supplierName, cost, date }], cheapest first */
export function supplierPrices(purchases: Row[]): Map<string, SupplierPrice[]> {
  const m = new Map<any, any>();
  for (const p of purchases) {
    if (!p.supplierId) continue;
    for (const i of p.items || []) {
      if (!(i.cost > 0)) continue;
      let per = m.get(i.productId);
      if (!per) m.set(i.productId, (per = new Map<any, any>()));
      const cur = per.get(p.supplierId);
      if (!cur || String(p.date) >= String(cur.date)) per.set(p.supplierId, { supplierId: p.supplierId, supplierName: p.supplierName, cost: i.cost, date: p.date });
    }
  }
  const out = new Map<any, any>();
  for (const [k, per] of m) out.set(k, [...per.values()].sort((a, b) => a.cost - b.cost));
  return out;
}

/** Amount a customer owes: credit sales minus payments received. */
export function customerBalance(db: Db, id: string): number {
  const w = windowSums(db); // stage 4: a device keeping recent history (src/balances.ts)
  if (w) return w.customer.get(id) || 0;
  const credit = db.sales.filter((s: any) => s.customerId === id).reduce((a: any, s: any) => a + clientOwes(s), 0); // an insurer's share is not the client's debt (step 22)
  const paid = db.payments.filter((p: any) => p.kind === 'customer' && p.partyId === id).reduce((a: any, p: any) => a + p.amount, 0);
  return credit - paid;
}
/** A client's loyalty points: earned minus spent on their sales (src/loyalty.ts, src/balances.ts) */
export function customerPoints(db: Db, id: string): number {
  const w = windowSums(db);
  if (w) return w.points.get(id) || 0;
  let n = 0;
  for (const s of db.sales) if (s.customerId === id) for (const e of pointsEntries(s)) n += e.amount;
  return n;
}
/** Amount we owe a supplier: purchases minus amounts paid on them, later payments and credit notes for returns. */
export function supplierBalance(db: Db, id: string): number {
  const w = windowSums(db);
  if (w) return w.supplier.get(id) || 0;
  const owed = db.purchases.filter((p: any) => p.supplierId === id).reduce((a: any, p: any) => a + (p.total - (p.paid ?? p.total)), 0);
  const paid = db.payments.filter((p: any) => p.kind === 'supplier' && p.partyId === id).reduce((a: any, p: any) => a + p.amount, 0);
  const credits = (db.supplierReturns || []).filter((r: any) => r.supplierId === id && r.settle === 'credit').reduce((a: any, r: any) => a + (r.total || 0), 0);
  return owed - paid - credits;
}

/** Normalise a Ugandan (or international) phone number to 2567XXXXXXXX form. */
export function normalizePhone(phone: unknown, country = '256'): string {
  let p = String(phone || '').replace(/[^\d+]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (p.startsWith('0')) p = country + p.slice(1);
  if (p.length === 9) p = country + p;
  return p;
}
/** Fill {placeholders} in a message template. */
export const fillTemplate = (tpl: unknown, vars: Record<string, any>): string => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
