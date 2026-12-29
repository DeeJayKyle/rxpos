// A branch asking another for stock (1.56). A request is a transfer that has not left yet: the same `transfers` record,
// status Requested → In transit (approved and sent, now with its batches) → Received; or Declined / Cancelled. No stock
// moves until it is sent, and an older app shows it with no button. Pure.
import { reorderAt } from './branchrules.ts';
import { isKit } from './kits.ts';
export const REQUESTED = 'Requested';
export const requestsFor = (db: any, branchId: any) => (db.transfers || []).filter((t: any) => t.fromId === branchId && t.status === REQUESTED);

/** The lines to send for a request: what was asked, no more than this branch has to send */
export const linesToSend = (t: any, stockOf: (id: any) => number) => (t.items || []).map((i: any) => ({ productId: i.productId, name: i.name, asked: i.qty, qty: Math.max(0, Math.min(Number(i.qty) || 0, stockOf(i.productId))) }));
/** What is low here and the other branch can spare: up to twice the alert level here, never taking them below theirs */
export function lowHere(products: any[], stock: (branch: any, id: any) => number, here: any, other: any) {
  const out: any[] = [];
  for (const p of products) {
    if (isKit(p)) continue;
    const level = reorderAt(p, here), have = stock(here, p.id);
    if (!(level > 0) || have > level) continue;
    const spare = Math.floor(stock(other, p.id) - reorderAt(p, other));
    const qty = Math.min(spare, Math.ceil(level * 2 - Math.max(0, have)));
    if (qty > 0) out.push({ productId: p.id, name: p.name, qty });
  }
  return out;
}
/** Is this change to a request allowed to stand? (the record as it is now decides, src/pages/Branches.tsx) */
export const stillAsked = (d: any, id: any) => (d.transfers || []).find((t: any) => t.id === id && t.status === REQUESTED);
