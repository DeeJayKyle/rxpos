// Add Stock's invoice-line rules, moved out of pages/Purchases.tsx: what a new medicine is sold by, a line's unit
// cost, cost of one selling unit and line total, and how an edit to quantity, cost, total or price changes the line.
// Pure (no React), so they can be tested on their own.
import type { Num } from './types.ts';

/** One line of a delivery being received. Fields hold what was typed: '' means not filled in yet. */
export type InvoiceLine = {
  qty?: Num; cost?: Num; total?: Num; by?: 'unit' | 'total'; recvSize?: Num; price?: Num; basePrice?: Num; derived?: boolean;
  [field: string]: any;
};

export const round2 = (n: number): number => Math.round(n * 100) / 100;
/** What a new medicine is sold by, from its formulation (it is received by the box and sold by these) */
export const unitForForm = (form: unknown): string => ({ Tablets: 'Tablet', Capsules: 'Capsule', Sachets: 'Sachet', Syrups: 'Bottle', Suspensions: 'Bottle', Injectables: 'Vial', Drops: 'Bottle', Creams: 'Tube', Ointments: 'Tube' })[form as 'Tablets'] || 'Unit';
export const numOrBlank = (n: unknown): string => (n === '' || n == null || !Number.isFinite(Number(n)) ? '' : String(round2(Number(n))));
/** Unit cost exactly as entered: a line typed as a total keeps total ÷ qty unrounded, so qty × cost = the invoice total */
export const unitCost = (l: InvoiceLine): number => (l.by === 'total' && l.total !== '' && Number(l.qty) > 0 ? Number(l.total) / Number(l.qty) : Number(l.cost) || 0);
/** Cost of one selling unit: a line received by the box divides the box cost by the units in a box */
export const baseCost = (l: InvoiceLine): number => unitCost(l) / (Number(l.recvSize) || 1);
export const lineTotal = (l: InvoiceLine): number => (l.by === 'total' && l.total !== '' ? Number(l.total) || 0 : (Number(l.qty) || 0) * (Number(l.cost) || 0));

/**
 * Apply an edit to a line. The person types the line total; the unit cost is worked out from it (total ÷ quantity) and
 * can't be typed (the owner's choice, 2026-11-13). A line started from a medicine's last cost keeps that cost as the
 * quantity changes until a total is typed. The retail price is never set by the app: a medicine already in the list
 * keeps its price until the person types a new one, and a new medicine has none until typed ("Use" applies the
 * cost + markup price only when tapped).
 */
export function editLine(l: InvoiceLine, patch: Partial<InvoiceLine>): InvoiceLine {
  const n = { ...l, ...patch };
  const qty = Number(n.qty) || 0;
  if ('total' in patch) { n.by = 'total'; n.cost = patch.total !== '' && qty > 0 ? numOrBlank(Number(patch.total) / qty) : ''; }
  else if ('cost' in patch) { n.by = 'unit'; n.total = patch.cost !== '' ? numOrBlank(Number(patch.cost) * qty) : ''; }
  else if ('qty' in patch) {
    if (n.by === 'total' && n.total !== '') n.cost = qty > 0 ? numOrBlank(Number(n.total) / qty) : '';
    else if (n.cost !== '') n.total = numOrBlank(Number(n.cost) * qty);
  }
  const priced = Number(n.basePrice) > 0; // a medicine already in the list, with its price
  // "undo": back to today's price (a new medicine: no price until one is typed)
  if ('price' in patch && patch.price === '' && priced) n.price = String(Number(n.basePrice));
  n.derived = false;
  return n;
}
