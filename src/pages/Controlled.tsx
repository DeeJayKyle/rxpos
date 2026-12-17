import { useState, useMemo, useRef } from 'react';
import { ShieldAlert, Search, Download } from 'lucide-react';
import { useStore, MAIN_BRANCH, downloadFile, toCSV } from '../store.tsx';
import { Tabs, Empty, PdfButton, SearchBox } from '../ui.tsx';
import { DataTable } from '../datatable.tsx';
import { showDate, dateLocale, friendlyWord } from '../showdate.ts';

/**
 * Controlled drugs register: every movement of each controlled medicine at this branch with a running balance, and
 * for each sale the patient, prescriber and prescription recorded at the POS. Plus a batch recall lookup (any
 * medicine): which sales took stock from a batch, so the patients can be contacted.
 */
export default function Controlled() {
  const [tab, setTab] = useState('register');
  return (
    <div className="page">
      <div className="page-head"><div><h1>Controlled Drugs &amp; Recalls</h1><div className="sub">Every dose in and out with a running balance, plus a quick batch look-up for recalls</div></div></div>
      <Tabs tabs={[['register', 'Controlled drugs register'], ['recall', 'Batch recall lookup']]} value={tab} onChange={setTab} />
      {tab === 'register' ? <Register /> : <Recall />}
    </div>
  );
}

function Register() {
  const { db, products, branchId, branch } = useStore();
  const list = useMemo(() => products.filter((p: any) => p.controlled).sort((a: any, b: any) => a.name.localeCompare(b.name)), [products]);
  const [id, setId] = useState(list[0]?.id || '');
  const p = list.find((x: any) => x.id === id);
  const saleBy = useMemo(() => new Map<any, any>(db.sales.map((s: any) => [s.number, s])), [db.sales]);
  const batchName = useMemo(() => new Map<any, any>(db.batches.map((b: any) => [b.id, b.batch])), [db.batches]);
  const lines = useMemo(() => {
    let bal = 0;
    return db.movements.filter((m: any) => m.productId === id && (m.branchId || MAIN_BRANCH) === branchId)
      .sort((a: any, b: any) => a.date.localeCompare(b.date)).map((m: any) => ({ ...m, bal: (bal += m.qty), sale: m.type === 'Sale' ? saleBy.get(m.ref) : null }));
  }, [db.movements, id, branchId, saleBy]);
  if (!list.length) return <div className="card"><Empty>No medicine is marked as a controlled drug. Tick "Controlled drug" on a medicine in the Medicine List.</Empty></div>;
  const csv = () => downloadFile(`register-${(p?.name || '').replace(/\W+/g, '-')}.csv`, toCSV(lines.map((m: any) => ({ date: m.date, type: m.type, reference: m.ref, batch: batchName.get(m.batchId) || '', in: m.qty > 0 ? m.qty : '', out: m.qty < 0 ? -m.qty : '', balance: m.bal,
    patient: m.sale?.controlled?.patient || '', patientId: m.sale?.controlled?.idNo || '', prescriber: m.sale?.controlled?.prescriber || '', prescriberReg: m.sale?.controlled?.prescriberReg || '', prescriptionNo: m.sale?.controlled?.rxNo || '', by: m.user }))), 'text/csv');
  return (
    <>
      <div className="row gap">
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Controlled medicine">{list.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <span className="muted small">{branch?.name} · balance now <strong>{p?.stock ?? 0}</strong></span>
        <span className="grow" />
        <button className="btn ghost tool-btn" title="Download as a spreadsheet (CSV)" onClick={csv}><Download size={16} /><span className="tool-label">CSV</span></button>
      </div>
      {/* the shared table (2026-11-26): every movement, 100 at a time as it scrolls; the PDF has all of them */}
      <DataTable id="controlled-register" rows={lines} sort={['date', -1]} resetKey={id + '|' + branchId} csv={false} empty="No movements of this medicine at this branch yet"
        pdf={{ title: `Controlled drugs register – ${p?.name || ''}`, subtitle: `${branch?.name || ''} · balance ${p?.stock ?? 0}` }} columns={[
          { id: 'date', label: 'Date', key: 'date', csv: (m: any) => new Date(m.date).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }), render: (m: any) => (friendlyWord(m.date) ? `${friendlyWord(m.date)} ${new Date(m.date).toLocaleTimeString([], { timeStyle: 'short' })}` : new Date(m.date).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })) },
          { id: 'type', label: 'Type', key: 'type' },
          { id: 'ref', label: 'Reference', sortBy: (m: any) => `${m.ref || ''}${m.note ? ` (${m.note})` : ''}`, render: (m: any) => <>{m.ref}{m.note ? ` (${m.note})` : ''}</> },
          { id: 'batch', label: 'Batch', sortBy: (m: any) => batchName.get(m.batchId) || '', render: (m: any) => batchName.get(m.batchId) || '—' },
          { id: 'patient', label: 'Patient · ID', sortBy: (m: any) => m.sale?.controlled?.patient || '', csv: (m: any) => (m.sale?.controlled ? `${m.sale.controlled.patient} · ${m.sale.controlled.idNo || ''}` : m.type === 'Sale' ? 'not recorded' : ''),
            render: (m: any) => { const c = m.sale?.controlled; return c ? <>{c.patient}<br /><small className="muted">{c.idNo}</small></> : m.type === 'Sale' ? <span className="text-warn small">not recorded</span> : ''; } },
          { id: 'prescriber', label: 'Prescriber · prescription', sortBy: (m: any) => m.sale?.controlled?.prescriber || '', csv: (m: any) => { const c = m.sale?.controlled; return c ? `${c.prescriber}${c.prescriberReg ? ` (${c.prescriberReg})` : ''} · Rx ${c.rxNo || ''}` : ''; },
            render: (m: any) => { const c = m.sale?.controlled; return c ? <>{c.prescriber}{c.prescriberReg ? ` (${c.prescriberReg})` : ''}<br /><small className="muted">Rx {c.rxNo}</small></> : ''; } },
          { id: 'in', label: 'In', num: true, className: 'text-ok', sortBy: (m: any) => (m.qty > 0 ? m.qty : 0), csv: (m: any) => (m.qty > 0 ? m.qty : ''), render: (m: any) => (m.qty > 0 ? m.qty : '') },
          { id: 'out', label: 'Out', num: true, className: 'text-danger', sortBy: (m: any) => (m.qty < 0 ? -m.qty : 0), csv: (m: any) => (m.qty < 0 ? -m.qty : ''), render: (m: any) => (m.qty < 0 ? -m.qty : '') },
          { id: 'bal', label: 'Balance', num: true, sortBy: (m: any) => m.bal, render: (m: any) => <strong>{m.bal}</strong> },
          { id: 'user', label: 'By', key: 'user' },
        ]} />
    </>
  );
}

function Recall() {
  const { db, products, batchesOf, fmt } = useStore();
  const [q, setQ] = useState('');
  const ref = useRef<any>(null);
  const code = q.trim().toLowerCase();
  const name = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p.name])), [products]);
  const batches = useMemo(() => (code.length < 2 ? [] : db.batches.filter((b: any) => String(b.batch || '').toLowerCase() === code)), [db.batches, code]);
  const ids = new Set<any>(batches.map((b: any) => b.id));
  const sold = useMemo(() => db.sales.filter((s: any) => s.status !== 'refunded').flatMap((s: any) => s.items.flatMap((i: any) => (i.kit ? (i.kit.components || []).flatMap((c: any) => c.alloc || []) : i.alloc || []).filter((a: any) => ids.has(a.batchId)) // a kit's medicines too
    .map((a: any) => ({ s, i, qty: a.qty, phone: db.customers.find((c: any) => c.id === s.customerId)?.phone || s.controlled?.idNo || '' })))), [db.sales, db.customers, code]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="row gap"><SearchBox value={q} onChange={setQ} placeholder="Batch number, exactly as on the recall notice" big /><PdfButton target={ref} title={`Batch recall – ${q}`} subtitle={`${sold.length} sales`} /></div>
      <div ref={ref} className="stack">
        {code.length >= 2 && !batches.length && <div className="card"><Empty>No batch numbered “{q}”</Empty></div>}
        {batches.map((b: any) => (
          <div key={b.id} className="card">
            <h3><ShieldAlert size={17} /> {name.get(b.productId) || '—'} · batch {b.batch} · expiry {b.expiry || '—'}</h3>
            <p className="small muted">Still in stock here: <strong>{batchesOf(b.productId).find((x: any) => x.id === b.id)?.qty || 0}</strong> (take it off the shelf: Expiring / Expired → Return, or Returns to Supplier) · received {b.received || '—'}</p>
          </div>
        ))}
        {batches.length > 0 && (
          <div className="card table-wrap">
            <h3><Search size={16} /> Sold from this batch: {sold.length} sale{sold.length === 1 ? '' : 's'}</h3>
            <table>
              <thead><tr><th>Date</th><th>Receipt</th><th>Customer</th><th>Phone / ID</th><th>Medicine</th><th className="num">Qty</th><th className="num">Value</th></tr></thead>
              <tbody>
                {sold.map((r: any, n: any) => <tr key={n}><td>{showDate(r.s.date)}</td><td>{r.s.number}</td><td>{r.s.controlled?.patient || r.s.customerName}</td><td>{r.phone}</td><td>{r.i.name}{r.i.kit ? ' (kit)' : ''}</td><td className="num">{r.qty}</td><td className="num">{r.i.kit ? '—' : fmt(r.qty * r.i.price)}</td></tr>)}
                {!sold.length && <Empty colSpan={7}>Nothing sold from this batch</Empty>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
