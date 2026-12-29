// Sync & stock conflicts (23 Dec 2026): each batch that two tills sold below zero (src/oversold.ts), with the sales
// that did it side by side, and "Reassign batch": the units are taken from the batch they really came from by two new
// adjustments (src/reassign.ts). Sales and earlier movements are never changed. Opened from the dashboard alert.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft } from 'lucide-react';
import { Modal } from '../ui.tsx';
import { audit, move, today, uid, useStore } from '../store.tsx';
import { toast } from '../feedback.tsx';
import { formatQty } from '../money.ts';
import { showDate, showDateTime } from '../showdate.ts';
import { REASSIGN, reassignPlan, reassignTargets } from '../reassign.ts';

/** The till that made a receipt, from its number (R-NTD-03-000412 → till 3) */
const tillOf = (ref: any) => { const m = String(ref || '').match(/^R-[A-Z0-9]+-(\d+)-\d+$/); return m ? `Till ${Number(m[1])}` : ''; };

function Conflict({ o }: any) {
  const { db, user, update, batchesOf, branchId, can, stockIndex } = useStore();
  const targets = useMemo(() => reassignTargets(batchesOf(o.productId), o.batchId, today()), [batchesOf, o.productId, o.batchId]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const target = targets.find((b: any) => b.id === pick) || targets[0];
  const bySale = useMemo(() => new Map<any, any>((db.sales || []).map((s: any) => [s.number, s])), [db.sales]);
  const reassign = async () => {
    const key = (id: any) => stockIndex.batch.get(`${branchId}|${id || 'lb-' + o.productId}`) || 0;
    const plan = reassignPlan({ productId: o.productId, fromId: o.batchId, short: -key(o.batchId), target: target && { ...target, qty: key(target.legacy ? null : target.id) } });
    if (plan.error) return toast(plan.error, 'warn');
    setBusy(true);
    try {
      const ref = 'RB-' + uid().slice(0, 8).toUpperCase();
      const note = `${o.lot || 'stock without a batch'} was sold below zero (${o.sales.map((s: any) => s.ref).filter(Boolean).join(', ')}); the units came from ${target.batch || 'stock without a batch'}`;
      await update((d: any) => {
        for (const m of plan.moves!) move(d, { ...m, type: 'Adjustment', ref, note, reason: REASSIGN, user: user.name, branchId });
        audit(d, user, 'Batch reassigned', `${o.name}: ${formatQty(plan.qty!)} moved from batch ${target.batch || '—'} to ${o.lot || '—'}, sold below zero (${ref})`, branchId);
      });
      toast(plan.left! > 0 ? `${formatQty(plan.qty!)} reassigned; ${formatQty(plan.left!)} still short: choose another batch or count the stock` : `${o.name}: batch put right`, plan.left! > 0 ? 'warn' : 'success');
    } catch (e: any) { toast('Nothing was changed: ' + e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="card conflict" data-testid="stock-conflict">
      <div className="row between gap wrap"><strong>{o.name}{o.lot ? ` · batch ${o.lot}` : ''}</strong><span className="badge danger">{formatQty(o.balance)} in stock</span></div>
      <div className="conflict-sales">
        {o.sales.map((s: any, i: number) => { const sale = bySale.get(s.ref); return (
          <div key={i} className="conflict-sale">
            <strong>{s.ref || 'Sale'}</strong>
            <span>{[tillOf(s.ref), s.user].filter(Boolean).join(' · ') || 'Unknown till'}</span>
            <small className="muted">{showDateTime(s.date)}</small>
            <span>{formatQty(s.qty)} taken{sale ? ` · ${sale.customerName || 'Walk-in'}` : ''}</span>
          </div>
        ); })}
      </div>
      {!can('stock.adjust') ? <small className="muted">Someone who may adjust stock puts this right.</small> : targets.length ? (
        <div className="row gap wrap">
          <label className="field grow"><span>The extra units came from</span>
            <select value={target.id} onChange={(e) => setPick(e.target.value)} aria-label={`Batch the extra ${o.name} came from`}>
              {targets.map((b: any) => <option key={b.id} value={b.id}>{b.batch || 'No batch'}{b.expiry ? ` · expires ${showDate(b.expiry)}` : ''} · {formatQty(b.qty)} in stock</option>)}
            </select></label>
          <button data-act="page" type="button" className="btn primary" disabled={busy} onClick={reassign}><ArrowRightLeft size={16} />Reassign batch</button>
        </div>
      ) : <small className="muted">No other batch of this medicine has stock. <Link to="/stock-count">Count it</Link> to put the stock right.</small>}
    </div>
  );
}

export default function StockConflicts({ list, onClose }: any) {
  return (
    <Modal wide title="Sync & stock conflicts" onClose={onClose}>
      <p className="muted small">These batches were sold below zero, usually because two tills sold the last packs while one was offline. Look at the shelf, then choose the batch the extra units came from. The sales stay as they are: the correction is added to the stock history.</p>
      <div className="stack">
        {list.map((o: any) => <Conflict key={o.productId + (o.batchId || '')} o={o} />)}
        {!list.length && <p className="text-ok">Everything is put right. No batch is below zero.</p>}
      </div>
    </Modal>
  );
}
