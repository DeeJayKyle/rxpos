// Expiring and expired stock (split out, 2026-12; code unchanged)
import { count as countOf } from '../plural.ts';
import { useMemo, useState } from 'react';
import { expiryByMonth } from '../morning.ts';
import { dateLocale, showDate } from '../showdate.ts';
import { useStore, daysUntil, move, audit } from '../store.tsx';
import { useNavigate, useLocation } from 'react-router-dom';
import { deviceSettings, setDevice } from '../device.ts';
import { lotChange } from '../stockcount.ts';
import { toast } from '../feedback.tsx';
import { FilterChips, Modal } from '../ui.tsx';
import ExpiryCalendar from '../components/ExpiryCalendar.tsx';
import { DataTable } from '../datatable.tsx';
import { expiryClass } from './Inventory.tsx';
import { formatQty } from '../money.ts';
import { useManagerApproval, useApprovalBox } from '../components/ManagerApproval.tsx';
import { lossLimit, needsApproval } from '../stockcontrol.ts';


/** Soon expiring / expired — per batch, so a medicine with several deliveries shows each lot separately. */
/** The next 12 months: what expires in each, at cost; the darker, the more money at risk. A month opens the calendar. */
function ExpiryMonths({ batches, fmt, onPick }: any) {
  const months = useMemo(() => expiryByMonth(batches), [batches]);
  const top = Math.max(1, ...months.map((x) => x.value));
  if (!months.some((x) => x.batches)) return null;
  return (
    <div className="expiry-months" role="list" aria-label="What expires each month, at cost">
      {months.map((x) => (
        <button key={x.ym} type="button" role="listitem" className={'expiry-month' + (x.batches ? '' : ' none')} style={{ '--risk': x.value / top } as any} disabled={!x.batches}
          onClick={() => onPick(x.y, x.m)} title={x.batches ? `${x.batches} batch${x.batches === 1 ? '' : 'es'}, ${fmt(x.value)} at cost: open the calendar` : 'Nothing expires'}>
          <span className="em-name">{new Date(Date.UTC(x.y, x.m, 1)).toLocaleDateString(dateLocale(), { month: 'short', timeZone: 'UTC' })}{x.m === 0 || x.ym === months[0].ym ? ` ${String(x.y).slice(2)}` : ''}</span>
          <strong className="em-value">{x.batches ? fmtShortMoney(x.value) : '—'}</strong>
          <small className="em-n">{x.batches ? `${x.batches} batch${x.batches === 1 ? '' : 'es'}` : ''}</small>
        </button>
      ))}
    </div>
  );
}

const fmtShortMoney = (v: number) => (v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'K' : String(Math.round(v)));


export function Expiry() {
  const { db, products, update, fmt, user, batchesOf, branchId, can, costs } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState(location.state?.tab === 'expired' ? 'expired' : 'soon');
  const warn = db.settings.expiryWarnDays || 90;
  const rows = useMemo(() => products.filter((p: any) => p.stock > 0).flatMap((p: any) => batchesOf(p.id).filter((b: any) => b.qty > 0 && b.expiry).map((b: any) => ({ ...b, p, days: daysUntil(b.expiry) })))
    .filter((r: any) => (tab === 'expired' ? r.days < 0 : r.days >= 0 && r.days <= warn))
    .sort((a: any, b: any) => a.expiry.localeCompare(b.expiry)), [products, batchesOf, tab, warn]);
  const [busy, setBusy] = useState(''); // the batch being written off (its button is disabled until it is saved)
  // F1: List | Calendar, kept on this device; the calendar shows every batch in stock with an expiry
  const [view, setViewState] = useState(() => deviceSettings().expiryView || 'list');
  const setView = (v: any) => { setViewState(v); setDevice({ expiryView: v }); };
  const [calStart, setCalStart] = useState<any>(null); // the month picked on the strip
  const allBatches = useMemo(() => products.filter((p: any) => p.stock > 0).flatMap((p: any) => batchesOf(p.id).filter((b: any) => b.qty > 0 && b.expiry).map((b: any) => ({ ...b, p, days: daysUntil(b.expiry) }))), [products, batchesOf]);
  // stock review (27 Nov 2026): the monthly expiry check writes off every expired batch in one step (or one batch), and
  // a write-off over the pharmacy's limit by someone who isn't a manager needs a manager's approval
  const [writing, setWriting] = useState<any>(null); // the batches about to be written off
  const expiredRows = useMemo(() => allBatches.filter((r: any) => r.days < 0), [allBatches]);
  const writeOff = (r: any) => setWriting([r]);
  const doWriteOff = async (list: any, approvedBy: any) => {
    setBusy('all');
    let done = 0, gone = 0, value = 0;
    try {
      await update((d: any) => {
        for (const r of list) {
          // stock audit (26 Nov 2026): only what the batch still holds. Written off on two devices (or written off again
          // before the list caught up), a batch went below zero: Monticope 38 → −38. What changed on the batch since this
          // list was drawn is taken into account, and nothing is written off when it is already empty.
          const qty = Math.round((r.qty + lotChange(d.movements, db.movements, { branchId, productId: r.p.id, batchId: r.legacy ? null : r.id })) * 1e6) / 1e6;
          if (!(qty > 0)) { gone++; continue; }
          move(d, { productId: r.p.id, qty: -qty, type: 'Expired write-off', ref: r.batch, reason: 'expired', ...(approvedBy ? { approvedBy } : {}), user: user.name, batchId: r.legacy ? null : r.id, branchId });
          audit(d, user, 'Expired write-off', `${r.p.name} batch ${r.batch}: ${qty} units (${fmt(qty * (r.cost || r.p.cost))})${approvedBy ? ` · approved by ${approvedBy}` : ''}`, branchId);
          done++; value += qty * (r.cost || r.p.cost || 0);
        }
      });
    } catch (e: any) { return toast(`Nothing was written off: ${e.message}`, 'error'); }
    finally { setBusy(''); }
    setWriting(null);
    if (!done) return toast('Already written off; nothing was changed', 'warn');
    toast(`${done} batch${done === 1 ? '' : 'es'} written off (${fmt(value)} at cost)${gone ? `; ${gone} already empty` : ''}`);
  };
  return (
    <div className="page">
      <div className="page-head"><div><h1>Expiring / Expired</h1><div className="sub">{countOf(rows.length, 'batch', 'batches')}{costs && <> · {fmt(rows.reduce((a: any, r: any) => a + r.qty * (r.cost || r.p.cost), 0))} at cost</>}</div></div>
        {can('stock.adjust') && expiredRows.length > 0 && <div className="row gap"><button data-act="stop" type="button" className="btn danger" disabled={!!busy} onClick={() => setWriting(expiredRows)} title="The monthly expiry check: every expired batch in stock here">Write off all expired ({expiredRows.length})</button></div>}
      </div>
      {writing && <WriteOffSheet rows={writing} busy={busy === 'all'} onCancel={() => setWriting(null)} onConfirm={doWriteOff} />}
      {costs && <ExpiryMonths batches={allBatches} fmt={fmt} onPick={(y: number, m: number) => { setCalStart([y, m]); setView('calendar'); }} />}
      <div className="list-filters">
        {view === 'list' && <FilterChips label="Show" value={tab} onChange={setTab} options={[['soon', `Expiring within ${warn} days`], ['expired', 'Expired']]} />}
        <div className="seg" role="radiogroup" aria-label="View">{[['list', 'List'], ['calendar', 'Calendar']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}</div>
      </div>
      {view === 'calendar' && <ExpiryCalendar key={calStart ? calStart.join('-') : 'next'} start={calStart} batches={allBatches} warn={warn} onOpen={(b: any) => navigate('/stock-card', { state: { productId: b.p.id } })} />}
      {view === 'list' && <DataTable id="expiry" className="phone-rows" rows={rows} rowKey={(r: any) => r.p.id + r.id} sort={['expiry', 1]} resetKey={tab}
        pdf={{ title: tab === 'expired' ? 'Expired stock' : `Expiring within ${warn} days`, subtitle: `${countOf(rows.length, 'batch', 'batches')} in stock${costs ? ` · ${fmt(rows.reduce((a: any, r: any) => a + r.qty * (r.cost || r.p.cost), 0))} at cost` : ''}` }}
        empty={tab === 'expired' ? 'No expired stock 🎉' : 'Nothing expiring soon 🎉'} columns={[
          { id: 'name', label: 'Medicine', className: 'row-title', sortBy: (r: any) => r.p.name, render: (r: any) => <strong>{r.p.name}</strong> },
          { id: 'batch', label: 'Batch', key: 'batch', className: 'batch-cell' },
          { id: 'expiry', label: 'Expiry', key: 'expiry', tdClass: (r: any) => 'nowrap ' + expiryClass(r.expiry, warn) },
          { id: 'when', label: 'When', sortBy: (r: any) => r.days, csv: (r: any) => r.days, tdClass: (r: any) => 'nowrap ' + expiryClass(r.expiry, warn), render: (r: any) => (r.days < 0 ? `${-r.days} days ago` : r.days === 0 ? 'today' : `in ${r.days} days`) },
          { id: 'qty', label: 'Qty', num: true, sortBy: (r: any) => r.qty, render: (r: any) => formatQty(r.qty) },
          ...(costs ? [{ id: 'value', label: 'Value', num: true, sortBy: (r: any) => r.qty * (r.cost || r.p.cost || 0), render: (r: any) => fmt(r.qty * (r.cost || r.p.cost)) }] : []),
          { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (r: any) => <>
            {(can('stock.receive') || can('stock.adjust')) && <button data-act="change" className="btn sm ghost" title="Send it back to the supplier for a credit note or refund" onClick={() => navigate('/returns', { state: { returnBatch: { productId: r.p.id, batchId: r.id, reason: r.days < 0 ? 'Expired' : 'Short expiry' } } })}>Return</button>}
            {tab === 'expired' && can('stock.adjust') && <button data-act="stop" className="btn sm danger" disabled={!!busy} onClick={() => writeOff(r)}>Write off</button>}
          </> },
        ]} />}
    </div>
  );
}


/** Writing off expired batches (one, or all of them in the monthly expiry check), with a manager's approval when the
 *  value is over the pharmacy's limit and someone else does it (stock review, 27 Nov 2026) */
function WriteOffSheet({ rows, busy, onCancel, onConfirm }: any) {
  const { db, fmt, user } = useStore();
  const value = rows.reduce((a: any, r: any) => a + r.qty * (Number(r.cost) || Number(r.p.cost) || 0), 0);
  const approvalWith = useManagerApproval();
  const approval = approvalWith(lossLimit(db.settings));
  const ap = useApprovalBox(approval, needsApproval(value, db.settings, user, db));
  const go = async (e: any) => {
    e.preventDefault();
    const by = ap.needed ? await ap.check() : null;
    if (ap.needed && !by) return;
    onConfirm(rows, by);
  };
  return (
    <Modal title={rows.length === 1 ? `Write off ${rows[0].p.name}?` : `Write off ${rows.length} expired batches?`} onClose={onCancel} wide={rows.length > 1}>
      <form className="stack" onSubmit={go}>
        <p>{rows.length === 1 ? `${formatQty(rows[0].qty)} of batch ${rows[0].batch} will be taken off stock.` : 'Every batch below will be taken off stock. A batch can also be sent back to its supplier instead (Return), for a credit note.'} The write-off is {fmt(value)} at cost, in the stock card and the audit log.</p>
        {rows.length > 1 && (
          <div className="table-wrap" style={{ maxHeight: 280, overflow: 'auto' }}>
            <table className="compact"><thead><tr><th>Medicine</th><th>Batch</th><th>Expired</th><th className="num">Qty</th><th className="num">Value</th></tr></thead><tbody>
              {rows.map((r: any) => <tr key={r.p.id + r.id}><td>{r.p.name}</td><td>{r.batch}</td><td>{showDate(r.expiry)}</td><td className="num">{formatQty(r.qty)}</td><td className="num">{fmt(r.qty * (Number(r.cost) || Number(r.p.cost) || 0))}</td></tr>)}
            </tbody></table>
          </div>
        )}
        {ap.needed && ap.fields(`A manager must approve a write-off over ${fmt(approval.limit)}`)}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onCancel}>Cancel</button><button data-act="stop" className="btn danger" disabled={busy || ap.blocked}>{busy ? 'Writing off…' : `Write off ${fmt(value)}`}</button></div>
      </form>
    </Modal>
  );
}
