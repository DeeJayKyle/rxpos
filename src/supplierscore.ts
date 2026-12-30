// Supplier scorecard (1.57, Reports → Money → Suppliers): for each supplier, how long an order takes to arrive, what came
// short against the order, and how its prices moved. Worked out from orders and deliveries already recorded. Pure.
const num = (v: unknown) => Number(v) || 0;
const day = (v: unknown) => String(v || '').slice(0, 10);

export type SupplierScore = { id: string; name: string; deliveries: number; total: number; timed: number; days: number | null; ordered: number; short: number; shortPct: number | null; shortLines: string[]; priced: number; move: number | null; rises: { name: string; from: number; to: number; pct: number }[] };

/** purchases: the period's deliveries (oldest or newest first); orders: every purchase order */
export function supplierScores(purchases: any[], orders: any[]): SupplierScore[] {
  const by = new Map<string, any>();
  const poOf = new Map((orders || []).filter((o) => o.purchaseId).map((o) => [o.purchaseId, o]));
  for (const p of (purchases || []).slice().sort((a, b) => day(a.date).localeCompare(day(b.date)))) {
    if (!p.supplierId) continue;
    const r = by.get(p.supplierId) || { id: p.supplierId, name: '', deliveries: 0, total: 0, timed: 0, sumDays: 0, ordered: 0, short: 0, shortLines: [], costs: new Map() };
    by.set(p.supplierId, r);
    r.name = p.supplierName || r.name || '—'; r.deliveries++; r.total += num(p.total);
    const po = poOf.get(p.id);
    // timed only when the order was marked as sent: a draft kept for a week is not the supplier's delay
    const took = po?.sentAt ? Math.round((Date.parse(day(p.date)) - Date.parse(day(po.sentAt))) / 864e5) : NaN;
    if (took >= 0) { r.timed++; r.sumDays += took; }
    if (po) {
      const got = new Map<string, number>();
      for (const i of p.items || []) got.set(i.productId, (got.get(i.productId) || 0) + num(i.qty));
      for (const i of po.items || []) {
        const want = num(i.qty), miss = Math.max(0, want - (got.get(i.productId) || 0));
        r.ordered += want; r.short += miss;
        if (miss > 0) r.shortLines.push(`${i.name}: ${miss} of ${want}`);
      }
    }
    for (const i of p.items || []) if (num(i.cost) > 0) { const c = r.costs.get(i.productId); if (c) { c.to = num(i.cost); c.n++; } else r.costs.set(i.productId, { name: i.name, from: num(i.cost), to: num(i.cost), n: 1 }); }
  }
  return [...by.values()].map((r) => {
    const twice = [...r.costs.values()].filter((c: any) => c.n > 1).map((c: any) => ({ name: c.name, from: c.from, to: c.to, pct: Math.round(((c.to - c.from) / c.from) * 1000) / 10 }));
    return { id: r.id, name: r.name, deliveries: r.deliveries, total: r.total, timed: r.timed, days: r.timed ? Math.round((r.sumDays / r.timed) * 10) / 10 : null,
      ordered: r.ordered, short: r.short, shortPct: r.ordered ? Math.round((r.short / r.ordered) * 100) : null, shortLines: r.shortLines,
      priced: twice.length, move: twice.length ? Math.round((twice.reduce((a: number, c: any) => a + c.pct, 0) / twice.length) * 10) / 10 : null,
      rises: twice.filter((c: any) => c.pct > 0).sort((a: any, b: any) => b.pct - a.pct).slice(0, 5) };
  }).sort((a, b) => b.total - a.total);
}
