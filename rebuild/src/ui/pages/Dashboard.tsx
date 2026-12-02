// Dashboard (matrix D12): today at a glance from the device's own data, so it works offline.
import { AlertTriangle, CalendarClock, PackageX, Wallet, Receipt } from 'lucide-react';
import { useQuery } from '../../app/client.ts';
import { Loading, Notice, PageHead, dateText, timeText, useCan, useMoney, useSession } from '../kit.tsx';

export function Dashboard({ go }: { go: (p: string) => void }) {
  const s = useSession();
  const can = useCan();
  const fmt = useMoney();
  const { data: d, error } = useQuery('dashboard');
  if (error) return <Notice tone="danger">{error.message}</Notice>;
  if (!d) return <Loading />;
  const seeMoney = can('dashboard.sales', 'reports');
  const max = Math.max(1, ...d.days.map((x) => x.total));
  return (
    <>
      <PageHead title="Dashboard" lead={`${dateText(s.today)} · ${s.branches.find((b) => b.id === s.branchId)?.name ?? ''} · signed in as ${s.user.name} (${s.user.roleName})`} />
      <div className="bento">
        <section className="tile hero">
          <h2>Today’s sales</h2>
          {seeMoney ? <p className="big">{fmt(d.today.total, true)}</p> : <p className="big">{d.today.count}</p>}
          <p>{d.today.count} receipts{seeMoney && can('reports') ? ` · gross profit ${fmt(d.today.profit)}` : ''}</p>
          <div className="quick">
            {can('pos.sell') && <button className="btn" onClick={() => go('/pos')}>New sale <kbd>F2</kbd></button>}
            {can('stock.receive') && <button className="btn" onClick={() => go('/add-stock')}>Add stock <kbd>F4</kbd></button>}
            <button className="btn" onClick={() => go('/sales')}>Sales history <kbd>F6</kbd></button>
          </div>
        </section>
        <Alert icon={<PackageX size={18} aria-hidden />} title="Out of stock" n={d.outOf} tone="danger" more={`${d.low} more running low`} onClick={() => go('/inventory')} />
        <Alert icon={<CalendarClock size={18} aria-hidden />} title="Expiring in 90 days" n={d.expiring} tone="warn" more={d.expired ? `${d.expired} expired batch${d.expired > 1 ? 'es' : ''} still on the shelf` : 'Nothing expired on the shelf'} onClick={() => go('/expiry')} />
        {seeMoney && (
          <section className="tile wide2">
            <h2>Sales, last 14 days</h2>
            <div className="bars" role="img" aria-label={`Daily sales for the last 14 days, highest ${fmt(max)}`}>
              {d.days.map((x) => (
                <div key={x.day} className={'bar' + (x.day === s.today ? ' now' : '')} title={`${dateText(x.day)}: ${fmt(x.total)} (${x.count} receipts)`}>
                  <span style={{ height: `${Math.max(2, (x.total / max) * 100)}%` }} />
                  <small>{new Date(x.day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>
                </div>
              ))}
            </div>
          </section>
        )}
        {seeMoney && (
          <section className="tile">
            <h2><Wallet size={16} aria-hidden /> This month</h2>
            <p className="big small-big">{fmt(d.month.total)}</p>
            <p className="muted">Expenses {fmt(d.month.expenses)}</p>
            <p className="muted">Owed by clients {fmt(d.owed)}</p>
          </section>
        )}
        {seeMoney && (
          <section className="tile">
            <h2>Best sellers this month</h2>
            <ol className="rank">{d.top.map((t) => <li key={t.name}><span>{t.name}</span><b>{fmt(t.total)}</b></li>)}</ol>
          </section>
        )}
        <section className="tile wide">
          <h2><Receipt size={16} aria-hidden /> Latest receipts today</h2>
          {d.recent.length ? (
            <table className="tbl compact">
              <thead><tr><th>Time</th><th>Receipt</th><th>Cashier</th><th>Paid by</th><th className="num">Total</th></tr></thead>
              <tbody>{d.recent.map((r) => (
                <tr key={r.id}><td>{timeText(r.date)}</td><td><a href={`#/sales?id=${r.id}`}>{r.number}</a>{r.isReturn && <span className="badge warn">Return</span>}</td><td>{r.cashier}</td><td>{r.payment}</td><td className="num">{fmt(r.total)}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="muted">No sales yet today.</p>}
        </section>
      </div>
    </>
  );
}

function Alert({ icon, title, n, tone, more, onClick }: { icon: React.ReactNode; title: string; n: number; tone: 'danger' | 'warn'; more: string; onClick: () => void }) {
  return (
    <button className={`tile alert ${n ? tone : ''}`} onClick={onClick}>
      <h2>{icon} {title}</h2>
      <p className="big">{n}</p>
      <p>{n ? <><AlertTriangle size={14} aria-hidden /> {more}</> : more}</p>
    </button>
  );
}
