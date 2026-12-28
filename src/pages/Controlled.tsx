import { useState, useMemo, useRef } from 'react';
import { ShieldAlert, Search, Download, AlertTriangle, Phone } from 'lucide-react';
import { useStore, put, del, now, downloadFile, toCSV } from '../store.tsx';
import { Tabs, Empty, PdfButton, SearchBox } from '../ui.tsx';
import { DataTable } from '../datatable.tsx';
import { showDate, dateLocale, friendlyWord } from '../showdate.ts';
import { useOlderHistory, olderNote } from '../history.ts';
import { stockLedger } from '../stockledger.ts';
import { recalledBatches, recallRows, callList } from '../recall.ts';
import { CallMenu } from '../calls.tsx';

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
  const { db: localDb, products, branchId, branch, syncCfg } = useStore();
  const [whole, setWhole] = useState(false); // 2026-12 audit: lines from before this device's history, on request
  const list = useMemo(() => products.filter((p: any) => p.controlled).sort((a: any, b: any) => a.name.localeCompare(b.name)), [products]);
  const [id, setId] = useState(list[0]?.id || '');
  const p = list.find((x: any) => x.id === id);
  const W = localDb?._window?.W || '';
  const older = useOlderHistory(localDb, syncCfg, whole ? '' : W, ['movements', 'sales'], id ? [id] : []);
  const db = older.db;
  const saleBy = useMemo(() => new Map<any, any>(db.sales.map((s: any) => [s.number, s])), [db.sales]);
  const batchName = useMemo(() => new Map<any, any>(db.batches.map((b: any) => [b.id, b.batch])), [db.batches]);
  const all = whole && older.state === 'cloud';
  const lines = useMemo(() => stockLedger(db, { productId: id, branchId, whole: all }).map((m: any) => ({ ...m, sale: m.type === 'Sale' ? saleBy.get(m.ref) : null })), [db, id, branchId, saleBy, all]);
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
      {W && <p className="muted small" role="status">{whole ? olderNote(older) : <>Lines from {showDate(W)}, starting from the balance brought forward. <button type="button" className="link-btn" onClick={() => setWhole(true)}>Show every line</button></>}</p>}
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
  const { db: localDb, products, batchesOf, fmt, syncCfg, user, update } = useStore();
  const [q, setQ] = useState('');
  const ref = useRef<any>(null);
  const code = q.trim().toLowerCase();
  const name = useMemo(() => new Map<any, any>(products.map((p: any) => [p.id, p.name])), [products]);
  const batches = useMemo(() => recalledBatches(localDb, products, code), [localDb.batches, products, code]); // eslint-disable-line react-hooks/exhaustive-deps
  // 2026-12 audit, fault 1: sales from before this device's history are fetched too, and until they are in, the page
  // says that the list is not complete (a patient left out of a recall is not called)
  const older = useOlderHistory(localDb, syncCfg, '', ['sales'], batches.map((b: any) => (b.legacy ? b.productId : b.id)));
  const sold = useMemo(() => recallRows(older.db.sales, batches), [older.db.sales, batches]);
  const people = useMemo(() => callList(sold, localDb.customers), [sold, localDb.customers]);
  const reached = useMemo(() => new Map<any, any>((localDb.recalls || []).filter((r: any) => r.batch === code).map((r: any) => [r.person, r])), [localDb.recalls, code]);
  const part = batches.length > 0 && (older.state === 'loading' || older.state === 'offline');
  const count = `${sold.length} sale${sold.length === 1 ? '' : 's'}`;
  const mark = (p: any) => update((d: any) => {
    const id = `${code}|${p.key}`;
    if (reached.has(p.key)) del(d, 'recalls', id);
    else put(d, 'recalls', { id, batch: code, person: p.key, name: p.name, phone: p.phone, by: user?.name || '', at: now() });
  });
  return (
    <>
      <div className="row gap"><SearchBox value={q} onChange={setQ} placeholder="Batch number, exactly as on the recall notice" big /><PdfButton target={ref} title={`Batch recall – ${q}`} subtitle={part ? `NOT COMPLETE: ${count} so far` : count} /></div>
      <div ref={ref} className="stack">
        {code.length >= 2 && !batches.length && <div className="card"><Empty>No batch numbered “{q}”</Empty></div>}
        {batches.map((b: any) => (
          <div key={b.id} className="card">
            <h3><ShieldAlert size={17} /> {name.get(b.productId) || '—'} · batch {b.batch} · expiry {b.expiry ? showDate(b.expiry) : '—'}</h3>
            <p className="small muted">Still in stock here: <strong>{batchesOf(b.productId).find((x: any) => x.id === b.id)?.qty || 0}</strong> (take it off the shelf: Expiring / Expired → Return, or Returns to Supplier) · received {b.received ? showDate(b.received) : '—'}</p>
          </div>
        ))}
        {part && (
          <div className="notice warn-notice" role="alert"><AlertTriangle size={16} aria-hidden="true" />{' '}
            {older.state === 'loading' ? <><strong>Still looking.</strong> Sales before {showDate(older.W)} are being fetched from the cloud.</>
              : <><strong>This list is not complete.</strong> Sales before {showDate(older.W)} are kept in the cloud. Connect to the internet and search again before you decide who to call.</>}
          </div>
        )}
        {batches.length > 0 && !(older.state === 'loading' && !people.length) && (
          <div className="card table-wrap" data-testid="recall-calls">
            <h3><Phone size={16} /> People to call: {people.length}{people.length > 0 && <small className="muted"> · {people.filter((p) => reached.has(p.key)).length} reached</small>}</h3>
            <table>
              <thead><tr><th>Name</th><th>Phone / ID</th><th>Receipts</th><th className="num">Qty kept</th><th>Reached</th></tr></thead>
              <tbody>
                {people.map((p) => { const r = reached.get(p.key); return (
                  <tr key={p.key}><td>{p.name}</td><td>{p.phone ? <span className="row gap">{p.phone}<CallMenu compact person={p} /></span> : p.idNo || <span className="text-warn">No phone number</span>}</td><td>{p.receipts.join(', ')}</td><td className="num">{p.qty}</td>
                    <td><label className="row gap"><input type="checkbox" checked={!!r} onChange={() => mark(p)} aria-label={`${p.name} was reached`} />{r ? <small className="muted">{r.by} · {showDate(r.at)}</small> : 'Not yet'}</label></td></tr>
                ); })}
                {!people.length && <Empty colSpan={5}>{part ? 'Nobody found so far' : 'Nobody bought from this batch'}</Empty>}
              </tbody>
            </table>
          </div>
        )}
        {batches.length > 0 && (
          <div className="card table-wrap">
            <h3><Search size={16} /> Sold from this batch: {count}{part ? ' so far' : ''}</h3>
            <table>
              <thead><tr><th>Date</th><th>Receipt</th><th>Customer</th><th>Medicine</th><th className="num">Qty</th><th className="num">Value</th></tr></thead>
              <tbody>
                {sold.map((r: any, n: any) => <tr key={n}><td>{showDate(r.s.date)}</td><td>{r.s.number}</td><td>{r.s.controlled?.patient || r.s.customerName}</td><td>{r.i.name}{r.i.kit ? ' (kit)' : ''}</td><td className="num">{r.qty}</td><td className="num">{r.i.kit ? '—' : fmt(r.qty * r.i.price)}</td></tr>)}
                {!sold.length && <Empty colSpan={6}>{part ? 'Nothing found so far' : 'Nothing sold from this batch'}</Empty>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
