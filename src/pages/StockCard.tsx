// Stock Card: every movement of one medicine, with its running balance (split out, 2026-12; code unchanged)
import { useStore, addBatch, move, audit, now } from '../store.tsx';
import { useLocation, Link } from 'react-router-dom';
import { useMemo, useState, useRef } from 'react';
import { useOlderHistory, olderNote } from '../history.ts';
import { stockLedger } from '../stockledger.ts';
import { useManagerApproval, useApprovalBox, ReasonFields } from '../components/ManagerApproval.tsx';
import { lossLimit, needsApproval, reasonReady, reasonNote, adjustmentBurst, BURST_ADJUSTMENTS } from '../stockcontrol.ts';
import { toast } from '../feedback.tsx';
import { removalSplit } from '../fefo.ts';
import { MedicinePicker, DateInput } from '../fields.tsx';
import { SlidersHorizontal, AlertTriangle } from 'lucide-react';
import { formatQty } from '../money.ts';
import { expiryClass } from './Inventory.tsx';
import { showDate, friendlyWord, dateLocale } from '../showdate.ts';
import { DataTable } from '../datatable.tsx';
import { Modal, Tabs } from '../ui.tsx';
import { packSlip, packText } from '../stockcount.ts';


/** Every stock movement for a medicine at this branch with running balance, plus counts/adjustments per batch. */
export function StockCard() {
  const { db, products, update, user, batchesOf, branchId, branch, can, fmt, syncCfg } = useStore();
  const location = useLocation();
  const stocked = useMemo(() => products.filter((x: any) => x.stock > 0 || x.totalStock > 0), [products]);
  const [id, setId] = useState(location.state?.productId || stocked[0]?.id || '');
  const [adjust, setAdjust] = useState<any>(null);
  const p = products.find((x: any) => x.id === id);
  // only medicines in stock (plus the one opened from elsewhere), never the whole built-in catalogue
  const choices = useMemo(() => (p && !stocked.some((x: any) => x.id === p.id) ? [p, ...stocked] : stocked), [stocked, p]);
  const batches = id ? batchesOf(id) : [];
  const batchName = useMemo(() => Object.fromEntries(db.batches.filter((b: any) => b.productId === id).map((b: any) => [b.id, b.batch])), [db.batches, id]);
  // 2026-12 audit, fault 2: starts from the balance brought forward; earlier lines are fetched on request
  const [whole, setWhole] = useState(false);
  const W = db?._window?.W || '';
  const older = useOlderHistory(db, syncCfg, whole ? '' : W, ['movements'], id ? [id] : []);
  const allLines = whole && older.state === 'cloud';
  const lines = useMemo(() => stockLedger(older.db, { productId: id, branchId, whole: allLines }), [older.db, id, branchId, allLines]);


  const unitName = String(p?.unit || 'unit').toLowerCase();
  const saving = useRef(false); // a second tap on Save while it is being saved must not record it twice
  // stock review (27 Nov 2026, src/stockcontrol.ts): a reason from a list, a manager's approval for a loss over the
  // pharmacy's limit, and a nudge to Stock Count when a stock take is being typed in as many adjustments
  const adjB = adjust ? batches.find((x: any) => x.id === adjust.batchId) : null;
  const adjDiff = !adjust ? 0 : adjust.mode === 'count' ? Number(adjust.counted) - (adjB?.qty || 0) : (Number(adjust.qty) || 0) * (adjust.mode === 'remove' ? -1 : 1);
  const adjLoss = Math.max(0, -adjDiff) * (Number(adjB?.cost) || Number(p?.cost) || 0);
  const approvalWith = useManagerApproval();
  const approval = approvalWith(lossLimit(db.settings));
  const ap = useApprovalBox(approval, needsApproval(adjLoss, db.settings, user, db));
  const [burst, setBurst] = useState(0);
  const saveAdjust = async (e: any) => {
    e.preventDefault();
    if (saving.current) return;
    const b = adjB;
    let batchId = b && !b.legacy ? b.id : null;
    const diff = adjDiff;
    if (!diff) return setAdjust(null);
    if (!reasonReady(adjust.reason, adjust.note)) return toast('Choose why the stock changed (and say why for “Other”)', 'warn');
    // Remove: never more than a batch holds (a batch going negative while others still have stock hides stock and value);
    // what the chosen batch doesn't have comes from the medicine's other batches, earliest expiry first
    let parts = null;
    if (adjust.mode === 'remove') {
      try { parts = removalSplit(batches, adjust.batchId, -diff); } catch (err: any) { toast(err.message, 'error'); return; }
    }
    saving.current = true;
    const approvedBy = ap.needed ? await ap.check() : null;
    if (ap.needed && !approvedBy) { saving.current = false; return; }
    const note = reasonNote(adjust.reason, adjust.note);
    const extra = { reason: adjust.reason, ...(approvedBy ? { approvedBy } : {}) };
    update((d: any) => {
      if (adjust.mode === 'add' && adjust.batchId === 'new') batchId = addBatch(d, { productId: p.id, batch: adjust.newBatch, expiry: adjust.newExpiry, cost: p.cost }).id;
      const type = adjust.mode === 'count' ? 'Stock count' : 'Adjustment';
      if (parts) for (const x of parts) move(d, { productId: p.id, qty: -x.qty, type, note, ...extra, user: user.name, batchId: x.batchId, branchId });
      else move(d, { productId: p.id, qty: diff, type, note, ...extra, user: user.name, batchId, branchId });
      const where = parts ? parts.map((x) => `${x.batch || '—'} −${x.qty}`).join(', ') : b?.batch || adjust.newBatch || '';
      audit(d, user, adjust.mode === 'count' ? 'Stock count' : 'Stock adjusted', `${p.name} ${where}: ${diff > 0 ? '+' : ''}${diff} (${note})${approvedBy ? ` · approved by ${approvedBy}` : ''}`, branchId);
    });
    toast('Stock updated');
    if (adjust.mode !== 'count') setBurst(adjustmentBurst(db.movements, user.name, now()) + 1);
    setAdjust(null);
    setTimeout(() => { saving.current = false; }, 800);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Stock Card</h1><div className="sub">{branch?.name} · {stocked.length.toLocaleString()} medicines in stock</div></div>
        <div className="row gap">
          <div className="card-find"><MedicinePicker products={choices} value={id} onPick={(x: any) => setId(x)} placeholder="Find medicine…" /></div>
          {p && p.stock > 0 && can('stock.adjust') && <button data-act="change" className="btn primary" onClick={() => { const first = batches.find((x: any) => x.qty > 0) || batches[0]; setAdjust({ mode: 'count', batchId: first?.id || 'new', counted: first?.qty || 0, qty: 1, reason: 'count', note: '', newBatch: '', newExpiry: '' }); }}><SlidersHorizontal size={16} />Count / adjust</button>}
        </div>
      </div>
      {burst >= BURST_ADJUSTMENTS && (
        <div className="notice warn-notice" role="status">
          <AlertTriangle size={15} /> You have made {burst} adjustments in the last hour. For a stock take, a <Link to="/stock-count">Stock count</Link> is safer:
          it gives a count sheet, can hide the system figures while counting, and shows every difference for review before anything changes.
          <button type="button" className="link-btn small" onClick={() => setBurst(0)}>Hide</button>
        </div>
      )}
      {p && (
        <div className="stats">
          <div className="card stat"><small>In stock here</small><strong>{p.stock}</strong><span className="muted small">{p.unit || 'units'}</span></div>
          {batches.filter((b: any) => b.qty).slice(0, 3).map((b: any) => (
            <div key={b.id} className="card stat"><small>Batch {b.batch}</small><strong>{formatQty(b.qty)}</strong><span className={'small ' + expiryClass(b.expiry, db.settings.expiryWarnDays || 90)}>Expires {showDate(b.expiry) || '—'}</span></div>
          ))}
        </div>
      )}
      {p && W && <p className="muted small" role="status">{whole ? olderNote(older) : <>Lines from {showDate(W)}, starting from the balance brought forward. <button type="button" className="link-btn" onClick={() => setWhole(true)}>Show every line</button></>}</p>}
      {/* the shared table (2026-11-26): every movement, newest first, 100 at a time (no longer cut at 500) */}
      <DataTable id="stock-card" rows={lines} sort={['date', -1]} resetKey={id + '|' + branchId} csv={`stock-card-${(p?.name || 'medicine').replace(/\W+/g, '-')}`}
        empty="No stock movements at this branch" columns={[
          { id: 'date', label: 'Date', sortBy: (m: any) => m.date, csv: (m: any) => m.date, render: (m: any) => (friendlyWord(m.date) ? `${friendlyWord(m.date)} ${new Date(m.date).toLocaleTimeString([], { timeStyle: 'short' })}` : new Date(m.date).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })) },
          { id: 'type', label: 'Type', key: 'type' },
          { id: 'batch', label: 'Batch', sortBy: (m: any) => (m.opening ? '' : m.batchId ? batchName[m.batchId] || '' : p?.batch || ''), render: (m: any) => (m.opening ? '' : m.batchId ? batchName[m.batchId] || '—' : p?.batch || '—') },
          { id: 'ref', label: 'Reference', sortBy: (m: any) => `${m.ref || ''}${m.note ? ` (${m.note})` : ''}`, render: (m: any) => <>{m.ref}{m.note ? ` (${m.note})` : ''}</> },
          { id: 'user', label: 'By', key: 'user' },
          { id: 'in', label: 'In', num: true, className: 'text-ok', sortBy: (m: any) => (m.qty > 0 ? m.qty : 0), render: (m: any) => (m.qty > 0 ? formatQty(m.qty) : '') },
          { id: 'out', label: 'Out', num: true, className: 'text-danger', sortBy: (m: any) => (m.qty < 0 ? -m.qty : 0), render: (m: any) => (m.qty < 0 ? formatQty(-m.qty) : '') },
          { id: 'bal', label: 'Balance', num: true, sortBy: (m: any) => m.bal, render: (m: any) => <strong>{formatQty(m.bal)}</strong> },
        ]} />
      {adjust && (
        <Modal title={`Count / adjust – ${p.name}`} onClose={() => setAdjust(null)}>
          <form onSubmit={saveAdjust} className="stack">
            <Tabs tabs={[['count', 'Physical count'], ['add', 'Add'], ['remove', 'Remove']]} value={adjust.mode} onChange={(mode: any) => setAdjust({ ...adjust, mode })} />
            <label className="field"><span>Batch</span>
              <select value={adjust.batchId} onChange={(e) => setAdjust({ ...adjust, batchId: e.target.value, counted: batches.find((b: any) => b.id === e.target.value)?.qty || 0 })}>
                {batches.filter((b: any) => b.qty > 0 || adjust.mode === 'add').map((b: any) => <option key={b.id} value={b.id}>{b.batch} · exp {showDate(b.expiry) || '—'} · {b.qty} in stock</option>)}
                {adjust.mode === 'add' && <option value="new">+ New batch…</option>}
              </select>
            </label>
            {adjust.mode === 'add' && adjust.batchId === 'new' && (
              <div className="form-grid">
                <label className="field"><span>Batch no.</span><input value={adjust.newBatch} onChange={(e) => setAdjust({ ...adjust, newBatch: e.target.value })} required /></label>
                <label className="field"><span>Expiry</span><DateInput monthYear value={adjust.newExpiry} onChange={(v: any) => setAdjust({ ...adjust, newExpiry: v })} required /></label>
              </div>
            )}
            {adjust.mode === 'count'
              ? <label className="field"><span>Counted quantity in {unitName}s (system says {batches.find((b: any) => b.id === adjust.batchId)?.qty || 0})</span><input type="number" min="0" value={adjust.counted} onChange={(e) => setAdjust({ ...adjust, counted: e.target.value })} required />
                {(() => {
                  // stock audit (26 Nov 2026): stock is in single units; a count typed in boxes set 300 tablets to 3
                  const sys = batches.find((b: any) => b.id === adjust.batchId)?.qty || 0, slip = packSlip(p, adjust.counted, sys), txt = packText(p, adjust.counted);
                  if (slip) return <small className="text-warn">Counted by the {slip.pack.name.toLowerCase()}? {adjust.counted} × {slip.pack.size} = {slip.units} {unitName}s. <button type="button" className="link-btn small" onClick={() => setAdjust({ ...adjust, counted: String(slip.units) })}>Use {slip.units}</button></small>;
                  return txt ? <small className="muted">= {txt}</small> : null;
                })()}</label>
              : <label className="field"><span>Quantity to {adjust.mode} ({unitName}s)</span><input type="number" min="1" value={adjust.qty} onChange={(e) => setAdjust({ ...adjust, qty: e.target.value })} required />
                {packText(p, adjust.qty) && <small className="muted">= {packText(p, adjust.qty)}</small>}</label>}
            <ReasonFields reason={adjust.reason} note={adjust.note} onChange={(patch: any) => setAdjust({ ...adjust, ...patch })} />
            {adjLoss > 0 && <small className="muted">Takes {fmt(adjLoss)} of stock off, at cost.</small>}
            {ap.needed && ap.fields(`A manager must approve taking off more than ${fmt(approval.limit)}`)}
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setAdjust(null)}>Cancel</button><button data-act="go" className="btn primary" disabled={ap.blocked}>Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
