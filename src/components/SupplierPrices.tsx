// What each supplier last charged (split out, 2026-12; code unchanged)
import { useStore, supplierPrices } from '../store.tsx';
import { useRef, useMemo } from 'react';
import { PdfButton, Empty } from '../ui.tsx';
import { showDate } from '../showdate.ts';


/** Each medicine bought from more than one supplier: what each charged last time, cheapest first */
export function SupplierPrices({ q }: any) {
  const { db, fmt } = useStore();
  const ref = useRef<any>(null);
  const names = useMemo(() => new Map<any, any>(db.products.map((p: any) => [p.id, p.name])), [db.products]);
  const rows = useMemo(() => [...supplierPrices(db.purchases)].filter(([, list]) => list.length > 1)
    .map(([pid, list]) => ({ pid, name: names.get(pid) || '—', list, gap: list[list.length - 1].cost - list[0].cost, pct: Math.round(((list[list.length - 1].cost - list[0].cost) / list[0].cost) * 100) }))
    .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.pct - a.pct), [db.purchases, names, q]);
  return (
    <div className="card table-wrap" ref={ref}>
      <div className="row between gap"><p className="muted small">Medicines you have bought from more than one supplier, with the price each charged last time. Reorder buys from the cheapest by default.</p>
        <PdfButton target={ref} title="Supplier prices" subtitle={`${rows.length} medicines with more than one supplier`} /></div>
      <table>
        <thead><tr><th>Medicine</th><th>Cheapest</th><th>Others (last price)</th><th className="num">Price gap</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.pid}>
              <td><strong>{r.name}</strong></td>
              <td><span className="badge ok">{r.list[0].supplierName}</span> {fmt(r.list[0].cost)}<br /><small className="muted">{showDate(r.list[0].date)}</small></td>
              <td>{r.list.slice(1).map((o: any) => <div key={o.supplierId} className="small">{o.supplierName}: <strong>{fmt(o.cost)}</strong> <span className="muted">({showDate(o.date)})</span></div>)}</td>
              <td className="num"><strong className={r.pct >= 10 ? 'text-warn' : ''}>{r.pct}%</strong><br /><small className="muted">{fmt(r.gap)} per unit</small></td>
            </tr>
          ))}
          {!rows.length && <Empty colSpan={4}>Buy the same medicine from two suppliers and their prices are compared here.</Empty>}
        </tbody>
      </table>
    </div>
  );
}
