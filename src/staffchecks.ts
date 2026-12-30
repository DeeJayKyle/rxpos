// Refunds, discounts and removed items by person (1.57, Reports → Sales → Refunds & discounts). "By staff" counts them
// where the sale was made; this one counts them under whoever did it, and lists each one. Not an accusation: the figures
// are for a manager to look at. Pure.
const num = (v: unknown) => Number(v) || 0;
export type Check = { id: string; date: string; who: string; what: 'Refund' | 'Return' | 'Discount' | 'Removed'; receipt: string; amount: number; why: string; ok: string };

/** The lines of a sale kept with an edit: "2× Panadol 500mg @ 500, 1× …" (src/pages/Sales.tsx saleSnapshot) → name → units */
function linesOf(text: unknown) {
  const m = new Map<string, number>();
  for (const x of String(text || '').matchAll(/(?:^|, )(-?[\d.]+)× (.*?) @ [\d.]+(?=, -?[\d.]+× |$)/g)) m.set(x[2], (m.get(x[2]) || 0) + num(x[1]));
  return m;
}
/** What an edit took off a sale: the medicines gone or fewer, in words, and by how much the total fell */
export function removedBy(edit: any): { amount: number; text: string } | null {
  const b = edit?.before, a = edit?.after;
  if (!b || !a) return null;
  const left = linesOf(a.items), gone: string[] = [];
  for (const [name, qty] of linesOf(b.items)) { const miss = qty - (left.get(name) || 0); if (miss > 0) gone.push(`${name} ×${miss}`); }
  return gone.length ? { amount: Math.max(0, num(b.total) - num(a.total)), text: gone.join(', ') } : null;
}

/** sales: every sale the pharmacy holds; inPeriod(isoDate) and here(sale) choose. */
export function staffChecks(sales: any[], inPeriod: (iso: any) => boolean, here: (s: any) => boolean = () => true) {
  const list: Check[] = [], sold = new Map<string, number>();
  for (const s of sales || []) {
    if (!here(s)) continue;
    const seller = String(s.cashier || 'Unknown'), receipt = s.number || '';
    if (s.returnOf) { if (inPeriod(s.date)) list.push({ id: s.id, date: s.date, who: seller, what: 'Return', receipt, amount: -num(s.total), why: s.refundReason || (s.items || []).map((i: any) => i.name).join(', '), ok: s.refundApprovedBy || '' }); continue; }
    if (inPeriod(s.date)) {
      sold.set(seller, (sold.get(seller) || 0) + num(s.total));
      if (num(s.discount) > 0) list.push({ id: s.id + ':d', date: s.date, who: seller, what: 'Discount', receipt, amount: num(s.discount), why: (s.items || []).map((i: any) => i.name).join(', '), ok: '' });
    }
    if (s.status === 'refunded' && inPeriod(s.refundedAt || s.date)) list.push({ id: s.id + ':r', date: s.refundedAt || s.date, who: s.refundedBy || seller, what: 'Refund', receipt, amount: num(s.total), why: s.refundReason || '', ok: s.refundApprovedBy || '' });
    (s.edits || []).forEach((e: any, n: number) => {
      if (!inPeriod(e.at)) return;
      const r = removedBy(e);
      if (r) list.push({ id: `${s.id}:e${n}`, date: e.at, who: e.by || seller, what: 'Removed', receipt, amount: r.amount, why: [r.text, e.reason].filter(Boolean).join(' · '), ok: '' });
    });
  }
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const by = new Map<string, any>();
  const row = (name: string) => by.get(name) || by.set(name, { name, sold: sold.get(name) || 0, refunds: 0, refundValue: 0, discounts: 0, discountValue: 0, removed: 0, removedValue: 0 }).get(name);
  for (const name of sold.keys()) row(name);
  for (const c of list) {
    const r = row(c.who);
    if (c.what === 'Discount') { r.discounts++; r.discountValue += c.amount; } else if (c.what === 'Removed') { r.removed++; r.removedValue += c.amount; } else { r.refunds++; r.refundValue += c.amount; }
  }
  const people = [...by.values()].map((r) => ({ ...r, given: r.refundValue + r.discountValue + r.removedValue, share: r.sold > 0 ? (r.refundValue + r.discountValue + r.removedValue) / r.sold : null }));
  return { list, people: people.sort((a, b) => b.given - a.given || b.sold - a.sold) };
}
