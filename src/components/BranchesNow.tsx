// Every branch on one phone screen (1.56): sales, cash, stock and who is working, for today, yesterday or the last 7 days.
import { useMemo, useState } from 'react';
import { useStore, today, dayOf, MAIN_BRANCH } from '../store.tsx';
import { FilterChips } from '../ui.tsx';
import { dayCash } from '../cashmoves.ts';
import { totalByMethod } from '../tenders.ts';
import { clientOwes } from '../insurance.ts';
import '../styles/branches.css';

const back = (day: string, n: number) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() - n); return dayOf(d.toISOString()); };
export function BranchesNow({ stock }: { stock: any[] }) {
  const { db, fmt, fmtShort } = useStore() as any;
  const [span, setSpan] = useState('today');
  const now = today();
  const rows = useMemo(() => {
    const days = span === 'today' ? [now] : span === 'yesterday' ? [back(now, 1)] : Array.from({ length: 7 }, (_, i) => back(now, i));
    const before = days.map((d) => back(d, days.length === 7 ? 7 : 1));
    return db.branches.map((b: any) => {
      let sales = 0, count = 0, prev = 0, credit = 0, momo = 0;
      for (const s of db.sales) {
        if ((s.branchId || MAIN_BRANCH) !== b.id || s.status === 'refunded') continue;
        const d = dayOf(s.date);
        if (before.includes(d)) prev += Number(s.total) || 0;
        if (!days.includes(d)) continue;
        sales += Number(s.total) || 0; if (!s.returnOf) count++;
        credit += clientOwes(s);
        for (const [k, v] of totalByMethod(s)) if (/momo|mobile|mtn|airtel/i.test(k)) momo += v;
      }
      const cash = days.reduce((a, d) => a + dayCash(db, b.id, d, dayOf).net, 0);
      const working = db.shifts.filter((s: any) => (s.branchId || MAIN_BRANCH) === b.id && !s.closedAt).map((s: any) => s.user);
      const st = stock.find((x) => x.id === b.id) || {};
      return { id: b.id, name: b.name, sales, count, prev, credit, momo, cash, working, stockValue: st.stockValue || 0, low: st.low || 0 };
    });
  }, [db, span, now, stock]);
  const sum = (k: string) => rows.reduce((a: number, r: any) => a + r[k], 0);
  const then = span === 'today' ? 'yesterday' : span === 'yesterday' ? 'the day before' : 'the 7 days before';
  const Row = ({ r, all }: any) => (
    <div className={'bn-row' + (all ? ' all' : '')} role="listitem" data-branch={r.id || 'all'}>
      <div className="bn-name"><strong>{r.name}</strong><small className="muted">{all ? '' : r.working.length ? `Working: ${[...new Set(r.working)].join(', ')}` : 'No shift open'}</small></div>
      {[['Sales', r.sales, <>{r.count} sale{r.count === 1 ? '' : 's'}<span className="bn-more"> · {then} {fmtShort(r.prev)}</span></>], ['Cash', r.cash, r.momo > 0 ? `Mobile Money ${fmtShort(r.momo)}` : ''], ['Stock', r.stockValue, r.low ? `${r.low} low` : 'none low']]
        .map(([k, v, more]: any) => <div key={k} className="bn-fig"><small>{k}</small><strong title={fmt(v)}>{fmtShort(v)}</strong><small className={k === 'Stock' && r.low ? 'text-warn' : 'muted'}>{more}</small></div>)}
      {r.credit > 0.5 && <small className="bn-credit text-warn">{fmt(r.credit)} sold on credit and not paid</small>}
    </div>);
  return (
    <section className="card branches-now" data-testid="branches-now">
      <div className="row between gap bn-head"><h3>All branches</h3><FilterChips label="Period" value={span} onChange={setSpan} options={[['today', 'Today'], ['yesterday', 'Yesterday'], ['week', '7 days']]} /></div>
      <div role="list">
        {rows.length > 1 && <Row all r={{ name: 'Together', sales: sum('sales'), count: sum('count'), prev: sum('prev'), cash: sum('cash'), momo: sum('momo'), stockValue: sum('stockValue'), low: sum('low'), credit: sum('credit') }} />}
        {rows.map((r: any) => <Row key={r.id} r={r} />)}
      </div>
      <p className="muted small">Cash is what the drawers took in less what went out. A till that is offline shows here once it syncs.</p>
    </section>
  );
}
