// Batch recall (2026-12 audit, fault 1): who bought from a batch. Pure, so it can be tested.
const text = (v: any) => String(v ?? '').trim().toLowerCase();

/** The batches with this number, and medicines that carry it without a batch record (`lb-<medicine>`, src/store.tsx) */
export function recalledBatches(db: any, products: any[], code: string) {
  const c = text(code);
  if (c.length < 2) return [];
  const found = (db.batches || []).filter((b: any) => text(b.batch) === c);
  const have = new Set(found.map((b: any) => b.productId));
  const legacy = products.filter((p: any) => text(p.batch) === c && !have.has(p.id)).map((p: any) => ({ id: 'lb-' + p.id, productId: p.id, batch: p.batch, expiry: p.expiry || '', legacy: true }));
  return [...found, ...legacy];
}

/** One row per sale line that took stock from these batches; returned quantities are taken off (src/returns.ts) */
export function recallRows(sales: any[], batches: any[]) {
  const ids = new Set(batches.filter((b) => !b.legacy).map((b) => b.id));
  const legacy = new Set(batches.filter((b) => b.legacy).map((b) => b.productId));
  const rows: any[] = [];
  for (const s of sales || []) {
    if (s.status === 'refunded') continue;
    for (const i of s.items || []) {
      const parts = i.kit ? (i.kit.components || []).flatMap((c: any) => (c.alloc || []).map((a: any) => ({ ...a, pid: c.id }))) : (i.alloc || []).map((a: any) => ({ ...a, pid: i.id }));
      for (const a of parts) if (a.batchId ? ids.has(a.batchId) : legacy.has(a.pid)) rows.push({ s, i, qty: Number(a.qty) || 0 });
    }
  }
  return rows.sort((a, b) => String(b.s.date).localeCompare(String(a.s.date)));
}

/** The people to call: one entry per client (or per receipt when the client is not known) */
export function callList(rows: any[], customers: any[]) {
  const byId = new Map((customers || []).map((c: any) => [c.id, c]));
  const people = new Map<string, any>();
  for (const r of rows) {
    const known = r.s.customerId && r.s.customerId !== 'walk-in' ? r.s.customerId : '';
    const key = known ? 'c:' + known : 's:' + (r.s.returnOf || r.s.id);
    const c: any = known ? byId.get(known) : null;
    const p = people.get(key) || { key, name: r.s.controlled?.patient || c?.name || r.s.customerName || 'Walk-in', phone: c?.phone || r.s.customerPhone || '', idNo: r.s.controlled?.idNo || '', qty: 0, receipts: [] as string[], last: '' };
    p.qty += r.qty;
    if (!r.s.returnOf && !p.receipts.includes(r.s.number)) p.receipts.push(r.s.number);
    if (String(r.s.date) > p.last) p.last = r.s.date;
    people.set(key, p);
  }
  return [...people.values()].filter((p) => p.qty > 0).sort((a, b) => Number(!!b.phone) - Number(!!a.phone) || String(b.last).localeCompare(String(a.last)));
}
