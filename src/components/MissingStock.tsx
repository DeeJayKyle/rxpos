// A delivery whose stock never went in (src/deliverystock.ts, found at a pharmacy on 11 Dec 2026): says which lines, and puts
// their stock in as receiving would have (their batch, a Purchase stock line on the delivery's day, the medicine's cost
// when this is its latest delivery), only after a person has seen the lines and said yes. Shown in View and in Edit.
//
// Stock must never go in twice, so: the device syncs first (the missing lines may be on their way), the lines are worked
// out again when saving and must be the ones the person saw, and each restored line has the same id on every device.
import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useStore, addBatch, put, audit, now, today, MAIN_BRANCH } from '../store.tsx';
import { ask, toast } from '../feedback.tsx';
import { showDate } from '../showdate.ts';
import { deliveriesMissing, missingStock, missingValue, raisedSince, restoreId, restoreTime } from '../deliverystock.ts';

export function MissingStock({ purchase, onDone }: { purchase: any; onDone?: () => void }) {
  const { db, fmt, update, user, can, syncCfg, syncNow } = useStore();
  const [busy, setBusy] = useState(false);
  const cur = db.purchases.find((x: any) => x.id === purchase.id) || purchase;
  const lines = useMemo(() => deliveriesMissing([cur], db.movements, db._window?.W).get(cur.id) || [], [cur, db.movements, db._window?.W]);
  if (!lines.length) return null;
  const allowed = can('stock.receive');
  const many = lines.length === 1 ? 'line' : 'lines';
  const seen = JSON.stringify(lines);

  const upToDate = async () => {
    if (!syncCfg?.key) return true; // a device on its own: there is nowhere else the stock could be
    const r = await syncNow();
    if (r?.state === 'ok') return true;
    toast('Connect to the internet first, so the stock can’t go in twice.', 'warn');
    return false;
  };
  const putBack = async () => {
    setBusy(true);
    try {
      if (!(await upToDate())) return;
      const counted = raisedSince(cur, lines, db.movements).map((l: any) => l.name);
      if (!(await ask({ title: `Put back the stock of ${cur.number}?`,
        message: `${lines.length} ${many} of this delivery never added ${lines.length === 1 ? 'its' : 'their'} stock. It goes in dated ${showDate(cur.date)}, worth ${fmt(missingValue(lines))} at the delivery’s costs. Compare with the shelf first.`,
        effects: [...(counted.length ? [`Check first: ${counted.join(', ')} had stock added by hand since this delivery, so it may be in already`] : []),
          ...lines.map((l: any) => `${l.name}: ${l.qty} × ${fmt(l.cost)}, batch ${l.batch || '—'}, expiry ${showDate(l.expiry) || '—'}`)],
        confirmText: 'Yes, put the stock back', focusCancel: true, cancelText: 'Not now' }))) return;
      const at = restoreTime(cur.date, now(), today()), br = cur.branchId || MAIN_BRANCH;
      let changed = false;
      await update((d: any) => {
        const p = d.purchases.find((x: any) => x.id === cur.id);
        const todo = p ? missingStock(p, d.movements) : [];
        if (JSON.stringify(todo) !== seen) { changed = true; return; } // not what the person said yes to
        const items = [...p.items], costFixes: string[] = [];
        for (const l of todo) {
          const b = addBatch(d, { productId: l.productId, batch: l.batch, expiry: l.expiry, cost: l.cost });
          if (l.cost > 0 && Number(b.cost) !== l.cost) put(d, 'batches', { ...b, cost: l.cost });
          put(d, 'movements', { id: restoreId(p, l), productId: l.productId, qty: l.qty, type: 'Purchase', ref: p.invoice || p.number, note: 'stock put back', user: user.name, batchId: b.id, branchId: br, date: at });
          items[l.n] = { ...items[l.n], batchId: b.id };
          // the latest bought cost (the owner's rule, 4 Dec 2026), as receiving sets it: only when no later delivery has the medicine
          const m = d.products.find((x: any) => x.id === l.productId);
          const later = d.purchases.some((x: any) => x.id !== p.id && String(x.date) > String(p.date) && (x.items || []).some((it: any) => it.productId === l.productId));
          if (m && l.cost > 0 && !later && Math.abs((Number(m.cost) || 0) - l.cost) > 1e-9) { put(d, 'products', { ...m, cost: l.cost }); costFixes.push(`${m.name}: ${fmt(m.cost || 0)} → ${fmt(l.cost)}`); }
        }
        // the delivery itself is changed only by someone who may edit deliveries (the cloud would refuse it otherwise)
        if (can('purchases.edit') && todo.some((l: any) => p.items[l.n].batchId !== items[l.n].batchId)) put(d, 'purchases', { ...p, items });
        if (costFixes.length) audit(d, user, 'Cost changed', `${costFixes.join('; ')} (stock of ${p.number} put back)`.slice(0, 1000), br);
        audit(d, user, 'Stock put back', `${p.number} from ${p.supplierName}: ${todo.length} line${todo.length === 1 ? '' : 's'}, ${fmt(missingValue(todo))}, dated ${showDate(p.date)} (its stock had never gone in)`, br);
      });
      if (changed) return toast('This delivery’s stock has just changed. Nothing was added: look at it again.', 'warn');
      toast(`The stock of ${cur.number} is in`);
      onDone?.();
    } catch (err: any) { toast(`The stock of ${cur.number} was NOT put back: ${err.message}`, 'error'); } finally { setBusy(false); }
  };
  const leave = async () => {
    if (!(await ask({ title: `Is the stock of ${cur.number} right already?`, message: 'Say yes only if the shelf and RxPOS agree, for example after a stock count. Nothing is added to stock, and this delivery is not flagged again.', confirmText: 'Yes, stock is right', focusCancel: true, cancelText: 'Go back' }))) return;
    try {
      await update((d: any) => {
        const p = d.purchases.find((x: any) => x.id === cur.id);
        if (!p) throw new Error('the delivery is no longer there.');
        put(d, 'purchases', { ...p, stockChecked: { by: user.name, at: now() } });
        audit(d, user, 'Delivery stock checked', `${p.number}: marked as right without adding stock (${lines.map((l: any) => `${l.name} ${l.qty}`).join(', ')})`.slice(0, 1000), p.branchId || MAIN_BRANCH);
      });
      toast(`${cur.number} is marked as checked`);
      onDone?.();
    } catch (err: any) { toast('Not saved: ' + err.message, 'error'); }
  };

  return (
    <div className="notice warn-notice row gap wrap missing-stock" role="alert">
      <AlertTriangle size={16} aria-hidden="true" />
      <span className="grow"><strong>{lines.length} {many} of this delivery never added {lines.length === 1 ? 'its' : 'their'} stock</strong> ({fmt(missingValue(lines))} at cost). First open RxPOS on the device that received it{cur.receivedBy ? ` (${cur.receivedBy})` : ''} and let it sync.{!allowed && ' Someone who may receive stock can put it back.'}</span>
      <span className="row gap wrap">
        {allowed && <button data-act="add" type="button" className="btn sm primary" disabled={busy} onClick={putBack}>{busy ? 'Checking…' : 'Put the stock back'}</button>}
        {can('purchases.edit') && <button data-act="plain" type="button" className="btn sm ghost" disabled={busy} onClick={leave}>Stock is right already</button>}
      </span>
    </div>
  );
}
