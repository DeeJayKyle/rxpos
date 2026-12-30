// Branches side by side for a period (1.57, Reports → Sales → Compare branches): sales, profit, expenses and stock losses. Pure.
import { shrinkage, costLookup } from './stockcontrol.ts';
const num = (v: unknown) => Number(v) || 0;
/** inPeriod(iso date or day); range: ISO start and end for the stock lines. Expenses with no branch are the main branch's. */
export function compareBranches(db: any, inPeriod: (d: any) => boolean, range: { from: string; to: string }) {
  const costOf = costLookup(db.products, db.batches);
  return (db.branches || []).map((b: any) => {
    const at = (r: any) => (r.branchId || 'main') === b.id;
    const sales = (db.sales || []).filter((s: any) => s.status !== 'refunded' && at(s) && inPeriod(s.date));
    const revenue = sales.reduce((a: number, s: any) => a + num(s.total) - num(s.tax), 0);
    const cost = sales.reduce((a: number, s: any) => a + (s.items || []).reduce((x: number, i: any) => x + num(i.cost) * num(i.qty), 0), 0);
    const expenses = (db.expenses || []).filter((e: any) => at(e) && inPeriod(e.date)).reduce((a: number, e: any) => a + num(e.amount), 0);
    const lost = shrinkage(db.movements, { ...range, costOf, branchId: b.id });
    const count = sales.filter((s: any) => !s.returnOf).length, profit = revenue - cost;
    return { id: b.id, name: b.name, count, revenue, average: count ? revenue / count : 0, profit, margin: revenue ? profit / revenue : null, expenses, losses: lost.net, lossPct: lost.pct, left: profit - expenses - lost.net };
  });
}
