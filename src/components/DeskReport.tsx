// The Cashier desk's report (1.56, src/deskreport.ts): waiting times, tokens nobody paid, medicine not collected.
import { useMemo, useState } from 'react';
import { Clock, Hourglass, PackageCheck, Ban } from 'lucide-react';
import { useStore, today } from '../store.tsx';
import { Stat, FilterChips, Empty } from '../ui.tsx';
import { deskReport, minutesText, LONG_WAIT } from '../deskreport.ts';
import { showDateTime } from '../showdate.ts';

export function DeskReport() {
  const { db, branchId, fmt } = useStore();
  const [days, setDays] = useState(1);
  const r = useMemo(() => { const d = new Date(today() + 'T00:00:00'); d.setDate(d.getDate() - days + 1); return deskReport(db, branchId, d.toISOString()); }, [db, branchId, days]);
  return (
    <div className="stack" data-testid="desk-report">
      <FilterChips label="Period" value={days} onChange={setDays} options={[[1, 'Today'], [7, '7 days'], [30, '30 days']]} />
      <div className="stats">
        <Stat label="Average wait to pay" value={minutesText(r.average)} sub={`${r.paid} token${r.paid === 1 ? '' : 's'} paid · longest ${minutesText(r.longest)}`} icon={Clock} tone="teal" />
        <Stat label={`Waited over ${LONG_WAIT} minutes`} value={r.slow} icon={Hourglass} tone="amber" />
        <Stat label="Not paid in time" value={r.unpaid.length} sub={r.unpaid.length ? `${fmt(r.unpaidValue)} not sold` : undefined} icon={Ban} tone="red" />
        <Stat label="Paid, not collected" value={r.collect.length} sub={r.collectAverage != null ? `usually collected in ${minutesText(r.collectAverage)}` : undefined} icon={PackageCheck} tone="amber" />
      </div>
      <section className="card"><h3>Paid for, not collected yet</h3>
        <table className="lines"><thead><tr><th>Token</th><th>Receipt</th><th>Client</th><th className="num">Amount</th><th>Paid</th></tr></thead><tbody>
          {r.collect.map((x: any) => <tr key={x.id}><td><strong>{x.token}</strong></td><td>{x.sale.number}</td><td>{x.sale.customerName || 'Walk-in'}</td><td className="num">{fmt(x.sale.total)}</td><td>{minutesText(x.mins)} ago</td></tr>)}
          {!r.collect.length && <Empty colSpan={5}>Everything paid for has been handed over.</Empty>}</tbody></table></section>
      <section className="card"><h3>Not paid in time</h3>
        <table className="lines"><thead><tr><th>Token</th><th>Sent by</th><th className="num">Amount</th><th>Sent</th></tr></thead><tbody>
          {r.unpaid.slice(0, 50).map((t: any) => <tr key={t.id}><td><strong>{t.token}</strong></td><td>{t.userName}{t.returnedBy ? <small className="muted"> · sent back by {t.returnedBy}</small> : ''}</td><td className="num">{fmt(t.total)}</td><td>{showDateTime(t.sentAt)}</td></tr>)}
          {!r.unpaid.length && <Empty colSpan={4}>Every token was paid, changed or cancelled.</Empty>}</tbody></table></section>
      <section className="card"><h3>By cashier</h3>
        <table className="lines"><thead><tr><th>Cashier</th><th className="num">Tokens paid</th><th className="num">Taken</th><th className="num">Average wait</th></tr></thead><tbody>
          {r.byCashier.map((c: any) => <tr key={c.cashier}><td>{c.cashier}</td><td className="num">{c.paid}</td><td className="num">{fmt(c.total)}</td><td className="num">{minutesText(c.average)}</td></tr>)}
          {!r.byCashier.length && <Empty colSpan={4}>No token paid in this period.</Empty>}</tbody></table></section>
      <p className="muted small">The wait runs from the token being sent to the payment. Tokens cancelled by staff are in the Audit Log.</p>
    </div>
  );
}
