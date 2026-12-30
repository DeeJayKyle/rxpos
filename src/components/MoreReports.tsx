// Reports added in 1.57: refunds and discounts by person, branches side by side, the supplier scorecard, price changes.
import { useMemo, useState } from 'react';
import { DataTable } from '../datatable.tsx';
import { FilterChips, Stat } from '../ui.tsx';
import { useStore, dayOf, localDate } from '../store.tsx';
import { showDate, showDateTime } from '../showdate.ts';
import { staffChecks } from '../staffchecks.ts';
import { compareBranches } from '../branchcompare.ts';
import { supplierScores } from '../supplierscore.ts';
import { PRICE_WORDS } from '../pricelog.ts';
import { useOlderHistory, olderNote } from '../history.ts';
import { count } from '../plural.ts';

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 1000) / 10}%`);
const period = (from: string, to: string) => `${showDate(from)} → ${showDate(to)}`;

export function ChecksReport({ db, fmt, from, to, here }: any) {
  const [who, setWho] = useState('');
  const { list, people } = useMemo(() => staffChecks(db.sales, (d) => dayOf(d) >= from && dayOf(d) <= to, here), [db.sales, from, to, here]);
  const rows = who ? list.filter((c) => c.who === who) : list;
  return (
    <>
      <p className="muted small">Under the person who did it, whoever made the sale. A high figure is a reason to ask, not proof of anything.</p>
      <DataTable id="report-checks" rows={people} rowKey={(r: any) => r.name} sort={['given', -1]} empty="No sales in these dates." pdf={{ title: 'Refunds and discounts by person', subtitle: period(from, to) }} columns={[
        { id: 'name', label: 'Staff', className: 'row-title', sortBy: (r: any) => r.name, csv: (r: any) => r.name, render: (r: any) => <strong>{r.name}</strong> },
        { id: 'refunds', label: 'Refunds', num: true, sortBy: (r: any) => r.refundValue, csv: (r: any) => r.refundValue, render: (r: any) => (r.refunds ? `${r.refunds} · ${fmt(r.refundValue)}` : '—') },
        { id: 'discounts', label: 'Discounts', num: true, sortBy: (r: any) => r.discountValue, csv: (r: any) => r.discountValue, render: (r: any) => (r.discounts ? `${r.discounts} · ${fmt(r.discountValue)}` : '—') },
        { id: 'removed', label: 'Removed from sales', num: true, sortBy: (r: any) => r.removedValue, csv: (r: any) => r.removedValue, render: (r: any) => (r.removed ? `${r.removed} · ${fmt(r.removedValue)}` : '—') },
        { id: 'given', label: 'Together', num: true, sortBy: (r: any) => r.given, csv: (r: any) => r.given, render: (r: any) => fmt(r.given) },
        { id: 'share', label: 'Against own sales', num: true, sortBy: (r: any) => r.share ?? -1, csv: (r: any) => pct(r.share), render: (r: any) => pct(r.share) },
      ]} />
      <div className="row gap wrap mt-3"><h3>Each one</h3>
        <select aria-label="Staff" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p.name}>{p.name}</option>)}</select></div>
      <DataTable id="report-checks-list" inHead={false} rows={rows} rowKey={(r: any) => r.id} sort={['date', -1]} resetKey={who} empty="No refunds, discounts or removed items in these dates." columns={[
        { id: 'date', label: 'When', sortBy: (r: any) => r.date, csv: (r: any) => r.date, render: (r: any) => showDateTime(r.date) },
        { id: 'who', label: 'Staff', sortBy: (r: any) => r.who, csv: (r: any) => r.who, render: (r: any) => r.who },
        { id: 'what', label: 'What', sortBy: (r: any) => r.what, csv: (r: any) => r.what, render: (r: any) => <span className={'badge ' + (r.what === 'Discount' ? '' : 'warn')}>{r.what}</span> },
        { id: 'receipt', label: 'Receipt', sortBy: (r: any) => r.receipt, csv: (r: any) => r.receipt, render: (r: any) => r.receipt },
        { id: 'amount', label: 'Amount', num: true, sortBy: (r: any) => r.amount, csv: (r: any) => r.amount, render: (r: any) => fmt(r.amount) },
        { id: 'why', label: 'Reason or items', csv: (r: any) => r.why, render: (r: any) => <>{r.why || '—'}{r.ok && <small className="muted"> · approved by {r.ok}</small>}</> },
      ]} />
    </>
  );
}

export function CompareReport({ db, fmt, from, to }: any) {
  const rows = useMemo(() => {
    const range = { from: new Date(from + 'T00:00:00').toISOString(), to: new Date(new Date(to + 'T00:00:00').getTime() + 864e5).toISOString() };
    return compareBranches(db, (d) => { const x = /^\d{4}-\d{2}-\d{2}$/.test(String(d)) ? d : dayOf(d); return x >= from && x <= to; }, range);
  }, [db, from, to]);
  const best = (k: string) => Math.max(...rows.map((r: any) => r[k]));
  const money = (id: string, label: string, bad = false) => ({ id, label, num: true, sortBy: (r: any) => r[id], csv: (r: any) => Math.round(r[id]),
    render: (r: any) => <span className={r[id] < 0 || (bad && r[id] > 0) ? 'text-danger' : !bad && rows.length > 1 && r[id] > 0 && r[id] === best(id) ? 'text-ok' : ''}>{fmt(r[id])}</span> });
  return (
    <>
      <p className="muted small">The highest sales and profit are in green. The Branch choice above is not used here.</p>
      <DataTable id="report-compare" rows={rows} rowKey={(r: any) => r.id} sort={['revenue', -1]} empty="No branches." pdf={{ title: 'Branches compared', subtitle: period(from, to) }} columns={[
        { id: 'name', label: 'Branch', className: 'row-title', sortBy: (r: any) => r.name, csv: (r: any) => r.name, render: (r: any) => <><strong>{r.name}</strong><br /><small className="muted">{count(r.count, 'sale')} · {fmt(r.average)} each</small></> },
        money('revenue', 'Sales'), money('profit', 'Gross profit'),
        { id: 'margin', label: 'Margin', num: true, sortBy: (r: any) => r.margin ?? -1, csv: (r: any) => pct(r.margin), render: (r: any) => pct(r.margin) },
        { id: 'expenses', label: 'Expenses', num: true, sortBy: (r: any) => r.expenses, csv: (r: any) => r.expenses, render: (r: any) => fmt(r.expenses) },
        money('losses', 'Stock losses', true), money('left', 'Left'),
      ]} />
      <p className="muted small">Left is gross profit less expenses and stock losses. Rent, salaries and other expenses recorded without a branch are all under the main branch, so compare Left with care.</p>
    </>
  );
}

export function SuppliersReport({ purchases, orders, fmt, from, to }: any) {
  const rows = useMemo(() => supplierScores(purchases, orders), [purchases, orders]);
  return (
    <>
      <p className="muted small">Days and shortages need an order: make it on the Reorder page, mark it as sent, then receive the delivery from it.</p>
      <DataTable id="report-suppliers" rows={rows} rowKey={(r: any) => r.id} sort={['total', -1]} empty="No deliveries in these dates." pdf={{ title: 'Suppliers', subtitle: period(from, to) }} columns={[
        { id: 'name', label: 'Supplier', className: 'row-title', sortBy: (r: any) => r.name, csv: (r: any) => r.name, render: (r: any) => <><strong>{r.name}</strong><br /><small className="muted">{count(r.deliveries, 'delivery', 'deliveries')}</small></> },
        { id: 'total', label: 'Bought', num: true, sortBy: (r: any) => r.total, csv: (r: any) => r.total, render: (r: any) => fmt(r.total) },
        { id: 'days', label: 'Days to arrive', num: true, sortBy: (r: any) => r.days ?? 1e9, csv: (r: any) => r.days ?? '', render: (r: any) => (r.days == null ? <span className="muted">No order</span> : <>{r.days}<br /><small className="muted">{count(r.timed, 'order')}</small></>) },
        { id: 'short', label: 'Came short', num: true, sortBy: (r: any) => r.shortPct ?? -1, csv: (r: any) => (r.shortPct == null ? '' : r.shortPct + '%'), render: (r: any) => (r.shortPct == null ? <span className="muted">No order</span> : <span className={r.shortPct >= 10 ? 'text-warn' : ''} title={r.shortLines.slice(0, 12).join('\n')}>{r.shortPct}%{r.shortLines[0] && <><br /><small className="muted">{r.shortLines[0]}{r.shortLines.length > 1 ? ` and ${r.shortLines.length - 1} more` : ''}</small></>}</span>) },
        { id: 'move', label: 'Prices', num: true, sortBy: (r: any) => r.move ?? -1e9, csv: (r: any) => (r.move == null ? '' : r.move + '%'), render: (r: any) => (r.move == null ? <span className="muted">Bought once</span> : <span className={r.move > 0 ? 'text-danger' : r.move < 0 ? 'text-ok' : ''}>{r.move > 0 ? '+' : ''}{r.move}%{r.rises[0] && <><br /><small className="muted">{r.rises[0].name}: {fmt(r.rises[0].from)} → {fmt(r.rises[0].to)}</small></>}</span>) },
      ]} />
    </>
  );
}

export function PricesReport({ fmt, from, to, here }: any) {
  const { db: local, syncCfg } = useStore();
  const older = useOlderHistory(local, syncCfg, from, ['priceChanges']);
  const [k, setK] = useState('all');
  const inDates = useMemo(() => (older.db.priceChanges || []).filter((c: any) => dayOf(c.date) >= from && dayOf(c.date) <= to && here(c)), [older.db.priceChanges, from, to, here]);
  const rows = k === 'all' ? inDates : inDates.filter((c: any) => c.k === k);
  const up = inDates.filter((c: any) => c.k !== 'cost' && c.to > c.from).length, down = inDates.filter((c: any) => c.k !== 'cost' && c.to < c.from).length;
  return (
    <>
      {olderNote(older) && <p className="muted small" role="status">{olderNote(older)}</p>}
      <div className="stats"><Stat label="Selling prices raised" value={up} /><Stat label="Selling prices lowered" value={down} tone={down ? 'amber' : undefined} /><Stat label="Costs changed" value={inDates.filter((c: any) => c.k === 'cost').length} /></div>
      <DataTable id="report-prices" rows={rows} sort={['date', -1]} resetKey={k} pdf={{ title: 'Price changes', subtitle: period(from, to) }}
        caption={<FilterChips label="Show" value={k} onChange={setK} options={[['all', 'All'], ['price', 'Retail'], ['wholesale', 'Wholesale'], ['cost', 'Cost']]} />}
        empty="No price was changed in these dates." columns={priceColumns(fmt, true)} />
    </>
  );
}
const priceColumns = (fmt: any, withName: boolean): any[] => [
  { id: 'date', label: 'When', sortBy: (c: any) => c.date, csv: (c: any) => c.date, render: (c: any) => showDateTime(c.date) },
  ...(withName ? [{ id: 'name', label: 'Medicine', className: 'row-title', sortBy: (c: any) => c.name, csv: (c: any) => c.name, render: (c: any) => <strong>{c.name}</strong> }] : []),
  { id: 'k', label: 'Price', sortBy: (c: any) => c.k, csv: (c: any) => PRICE_WORDS[c.k], render: (c: any) => PRICE_WORDS[c.k] || c.k },
  { id: 'from', label: 'From', num: true, sortBy: (c: any) => c.from, csv: (c: any) => c.from, render: (c: any) => fmt(c.from) },
  { id: 'to', label: 'To', num: true, sortBy: (c: any) => c.to, csv: (c: any) => c.to, render: (c: any) => <strong>{fmt(c.to)}</strong> },
  { id: 'change', label: 'Change', num: true, sortBy: (c: any) => (c.to - c.from) / c.from, csv: (c: any) => Math.round(((c.to - c.from) / c.from) * 100) + '%', render: (c: any) => { const v = Math.round(((c.to - c.from) / c.from) * 100); return <span className={v < 0 ? 'text-danger' : ''}>{v > 0 ? '+' : ''}{v}%</span>; } },
  { id: 'by', label: 'Changed by', sortBy: (c: any) => c.by, csv: (c: any) => c.by, render: (c: any) => <>{c.by}<br /><small className="muted">{c.how}</small></> },
];

/** The last changes of one medicine (Medicines → a medicine's panel) */
export function PriceHistory({ p }: any) {
  const { db, fmt } = useStore();
  const list = useMemo(() => (db.priceChanges || []).filter((c: any) => c.productId === p.id).sort((a: any, b: any) => String(b.date).localeCompare(String(a.date))).slice(0, 6), [db.priceChanges, p.id]);
  return (
    <div className="mi-block" data-testid="price-history">
      <h4>Price changes</h4>
      {list.length ? <ul className="plain-list small">{list.map((c: any) => <li key={c.id}>{PRICE_WORDS[c.k] || c.k}: {fmt(c.from)} → <strong>{fmt(c.to)}</strong> <span className="muted">· {c.by}, {showDate(localDate(new Date(c.date)))}</span></li>)}</ul>
        : <p className="muted">None noted yet.</p>}
    </div>
  );
}
