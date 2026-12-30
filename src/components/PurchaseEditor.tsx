// Correcting a saved delivery (split out, 2026-12; code unchanged)
import { closedSet, inClosedDay } from '../dayclose.ts';
import { MissingStock } from './MissingStock.tsx';
import { useStockCols, EDIT_LABEL, DateFormatChoice } from '../pages/Purchases.tsx';
import { useStore, dayOf, MAIN_BRANCH, uid, move, addBatch, put, now, audit, today } from '../store.tsx';
import { useDateFormat, DateInput, MedicinePicker } from '../fields.tsx';
import { useState } from 'react';
import { numOrBlank } from '../purchaselines.ts';
import { nextHue, COL_VARS as COL_HUES, lineStyle } from '../linecolors.ts';
import { toast } from '../feedback.tsx';
import { repack, packText } from '../stockcount.ts';
import { Modal } from '../ui.tsx';
import { ColTh } from '../tablekit.tsx';
import { RotateCcw, Trash2, Plus } from 'lucide-react';


/** Admin, manager or pharmacist: correct a past delivery: change any line (medicine, batch, expiry, quantity, line
 *  total), remove lines and add lines that were missed. As in Add Stock (the owner's choice, 2026-11-14), the unit cost
 *  is not typed: it is the line total ÷ quantity. A line keeps its unit cost when only the quantity changes, until a
 *  new total is typed (then the total stays and the cost follows the quantity). Every change moves stock with a "Purchase edit" movement on the right
 *  batch, so stock and history stay true; stock that was already sold can't be taken back. */
export function PurchaseEditor({ purchase, onClose }: any) {
  // the same column order (and widths) as Add Stock on this device (the shared table, 2026-11-26)
  const stockCols = useStockCols();
  const editCols = stockCols.shown.filter((k) => k in EDIT_LABEL);
  const { db, products, fmt, update, user, batchesOf } = useStore();
  const br = purchase.branchId || MAIN_BRANCH;
  const dateFmt = useDateFormat();
  const [f, setF] = useState(() => ({ supplierId: purchase.supplierId || '', invoice: purchase.invoice || '', notes: purchase.notes || '', date: purchase.date, paid: purchase.paid ?? purchase.total, reason: '',
    items: purchase.items.map((i: any, n: any) => ({ ...i, key: uid(), hue: n % 8, orig: n, total: numOrBlank((Number(i.qty) || 0) * (Number(i.cost) || 0)), by: 'unit' })) }));
  const live = f.items.filter((i: any) => !i.removed);
  const unitOf = (i: any) => String(products.find((x: any) => x.id === i.productId)?.unit || 'unit').toLowerCase();
  /** the line's cost: total ÷ quantity once a total was typed (unrounded, so quantity × cost = the invoice total) */
  const costOf = (i: any) => (i.by === 'total' && i.total !== '' && Number(i.qty) > 0 ? Number(i.total) / Number(i.qty) : Number(i.cost) || 0);
  const totalOf = (i: any) => (i.by === 'total' && i.total !== '' ? Number(i.total) || 0 : (Number(i.qty) || 0) * (Number(i.cost) || 0));
  const total = live.reduce((a: any, i: any) => a + totalOf(i), 0);
  // the same rule as Add Stock's editLine: a typed total stays and the cost follows; otherwise the total follows qty × cost
  const setItem = (key: any, patch: any) => setF((x) => ({ ...x, items: x.items.map((i: any) => {
    if (i.key !== key) return i;
    const n = { ...i, ...patch };
    const qty = Number(n.qty) || 0;
    if ('total' in patch) { n.by = 'total'; n.cost = patch.total !== '' && qty > 0 ? Number(patch.total) / qty : ''; }
    else if ('cost' in patch) { n.by = 'unit'; n.total = patch.cost !== '' ? numOrBlank(Number(patch.cost) * qty) : ''; }
    else if ('qty' in patch) {
      if (n.by === 'total' && n.total !== '') n.cost = qty > 0 ? Number(n.total) / qty : '';
      else if (n.cost !== '') n.total = numOrBlank(Number(n.cost) * qty);
    }
    return n;
  }) }));
  const addItem = () => setF((x) => ({ ...x, items: [...x.items, { key: uid(), hue: nextHue(), productId: '', name: '', batch: '', expiry: '', qty: 1, cost: '', total: '', by: 'unit' }] }));
  // a line added (or its medicine changed) starts from that medicine's last cost, until its total is typed
  const pickMedicine = (i: any, id: any) => { const p = products.find((x: any) => x.id === id); if (p) setItem(i.key, { productId: p.id, name: p.name, ...(i.cost === '' || i.orig == null ? { cost: p.cost || '' } : {}) }); };
  const findBatch = (d: any, i: any) => (i.batchId && d.batches.find((b: any) => b.id === i.batchId)) || d.batches.find((b: any) => b.productId === i.productId && b.batch === String(i.batch || '').trim() && (b.expiry || '') === (i.expiry || ''));
  // what happens to each original line: kept (maybe changed), or taken out (removed, quantity 0, or another medicine)
  const plan = () => purchase.items.map((o: any, n: any) => {
    const i = f.items.find((x: any) => x.orig === n);
    const out = !i || i.removed || !(Number(i.qty) > 0) || i.productId !== o.productId;
    return { o, i, out };
  });
  const save = async (e: any) => {
    e.preventDefault();
    const badDate = e.currentTarget.querySelector('.date-input.bad input[type=text]');
    if (badDate) { badDate.focus(); return toast(`${badDate.getAttribute('aria-label') || 'A date'}: ${badDate.title}. Fix the box marked in red.`, 'error'); }
    const closedDays = closedSet(db.dayCloses);
    if (inClosedDay(purchase, closedDays, dayOf) || inClosedDay({ ...purchase, date: f.date }, closedDays, dayOf)) return toast('That day or month is closed, so its deliveries can\'t be changed. An administrator can reopen it under Shifts & Cash-up.', 'warn');
    if (!f.reason.trim()) return toast('Say why the delivery is being changed', 'warn');
    const added = f.items.filter((i: any) => !i.removed && (i.orig == null || i.productId !== purchase.items[i.orig].productId) && (i.productId || Number(i.qty) > 0));
    for (const i of added) {
      if (!i.productId) return toast('Choose the medicine for every added line (or remove the line)', 'warn');
      if (!(Number(i.qty) > 0)) return toast(`${i.name}: type the quantity received`, 'warn');
    }
    if (!live.some((i: any) => i.productId && Number(i.qty) > 0)) return toast('A delivery needs at least one line. To cancel it completely, remove the lines one by one is not possible: return the stock to the supplier instead.', 'warn');
    // can't take back more than is still in that batch
    for (const { o, i, out } of plan()) {
      const moved = !out && (i.batch !== o.batch || i.expiry !== o.expiry);
      const less = out ? o.qty : o.qty - (Number(i.qty) || 0);
      const b = findBatch(db, o);
      const have = b ? (batchesOf(o.productId, br).find((x: any) => x.id === b.id)?.qty || 0) : 0;
      const need = moved ? o.qty : less;
      if (need > 0 && need > have) return toast(`${o.name}: only ${have} of batch ${o.batch} left (some was already sold), so it can't be ${out ? 'removed' : 'reduced by more than ' + have}.`, 'error');
    }
    const supplier = db.suppliers.find((x: any) => x.id === f.supplierId);
    // stock audit (26 Nov 2026): the stock moves below are worked out from the delivery as it was opened. Saved twice (a
    // second press) or edited on another device since, they were applied twice; now nothing is saved and it is reopened.
    let stale = false;
    try { await update((d: any) => {
      const cur = d.purchases.find((x: any) => x.id === purchase.id);
      if (!cur || (cur.updatedAt || '') !== (purchase.updatedAt || '')) { stale = true; return; }
      const items = [];
      const costFixes: string[] = [];
      const mv = (productId: any, qty: any, batchId: any, note?: any) => move(d, { productId, qty, type: 'Purchase edit', ref: purchase.number, ...(note ? { note } : {}), user: user.name, batchId, branchId: br });
      for (const { o, i, out } of plan()) {
        const old = findBatch(d, o);
        if (out) { if (old) mv(o.productId, -o.qty, old.id, i && !i.removed && Number(i.qty) > 0 ? 'medicine corrected' : 'line removed'); continue; }
        const qty = Math.max(0, Math.round(Number(i.qty) || 0)), cost = costOf(i);
        let batchId = old?.id;
        if ((i.batch !== o.batch || i.expiry !== o.expiry) && old) {
          mv(o.productId, -o.qty, old.id, 'batch corrected');
          batchId = addBatch(d, { productId: o.productId, batch: i.batch, expiry: i.expiry, cost }).id;
          if (qty) mv(o.productId, qty, batchId, 'batch corrected');
        } else if (qty !== o.qty) {
          if (!old) batchId = addBatch(d, { productId: o.productId, batch: i.batch, expiry: i.expiry, cost }).id;
          mv(o.productId, qty - o.qty, batchId);
        }
        if (batchId && cost !== o.cost) { const b = d.batches.find((x: any) => x.id === batchId); if (b) put(d, 'batches', { ...b, cost }); }
        // a corrected cost on the medicine's latest delivery is its cost too (as receiving sets it): before, the batch was
        // corrected but the medicine kept the wrong cost, so sales went on showing a loss (JBM, 3 Dec 2026)
        if (cost > 0 && Math.abs(cost - (Number(o.cost) || 0)) > 1e-9 && !d.purchases.some((x: any) => x.id !== purchase.id && String(x.date) > String(f.date) && (x.items || []).some((it: any) => it.productId === o.productId))) {
          const p = d.products.find((x: any) => x.id === o.productId);
          if (p && Math.abs((Number(p.cost) || 0) - cost) > 1e-9) { put(d, 'products', { ...p, cost }); costFixes.push(`${p.name}: ${fmt(p.cost || 0)} → ${fmt(cost)} a ${String(p.unit || 'unit').toLowerCase()}`); }
        }
        const { key, orig, removed, hue: _h, total: _t, by: _b, ...rest } = i;
        items.push(repack({ ...rest, qty, cost, batchId }, qty)); // "received as 5 Boxes" follows the new quantity
      }
      // lines added on this edit (or a line whose medicine was corrected): new stock into their batch
      for (const i of added) {
        const qty = Math.max(0, Math.round(Number(i.qty) || 0)), cost = costOf(i);
        const b = addBatch(d, { productId: i.productId, batch: i.batch, expiry: i.expiry, cost });
        mv(i.productId, qty, b.id, i.orig == null ? 'line added' : 'medicine corrected');
        const { key, orig, removed, hue: _h, total: _t, by: _b, ...rest } = i;
        items.push({ ...rest, name: products.find((x: any) => x.id === i.productId)?.name || i.name, qty, cost, batchId: b.id });
      }
      const newTotal = items.reduce((a, i) => a + i.qty * i.cost, 0);
      put(d, 'purchases', { ...purchase, supplierId: f.supplierId, supplierName: supplier?.name || purchase.supplierName, invoice: f.invoice, notes: f.notes.trim(), date: f.date, items, total: newTotal,
        paid: Math.min(Number(f.paid) || 0, newTotal), editedBy: user.name, editedAt: now(),
        edits: [...(purchase.edits || []), { at: now(), by: user.name, reason: f.reason.trim(), before: { total: purchase.total, lines: purchase.items.length } }] });
      const changes = [];
      const removedN = plan().filter((x: any) => x.out && !(x.i && !x.i.removed && Number(x.i.qty) > 0)).length, addedN = added.filter((i: any) => i.orig == null).length, swapped = added.length - addedN;
      if (removedN) changes.push(`${removedN} line${removedN > 1 ? 's' : ''} removed`);
      if (addedN) changes.push(`${addedN} added`);
      if (swapped) changes.push(`${swapped} medicine${swapped > 1 ? 's' : ''} corrected`);
      if (costFixes.length) audit(d, user, 'Cost changed', `${costFixes.join('; ')} (on editing ${purchase.number})`.slice(0, 1000), br);
      audit(d, user, 'Purchase edited', `${purchase.number}: ${fmt(purchase.total)} → ${fmt(newTotal)}${changes.length ? ', ' + changes.join(', ') : ''} (${f.reason.trim()})`, br);
    }); } catch (err: any) { return toast(`${purchase.number} was NOT changed: ${err.message}`, 'error'); }
    if (stale) { onClose(); return toast(`${purchase.number} was changed since it was opened; nothing was saved. Open it again to edit it.`, 'warn'); }
    toast(`${purchase.number} updated; stock adjusted`);
    onClose();
  };
  return (
    <Modal title={`Edit purchase ${purchase.number}`} onClose={onClose} wide>
      <MissingStock purchase={purchase} onDone={onClose} />
      <form onSubmit={save} className="stack">
        <div className="form-grid">
          <label className="field"><span>Supplier</span><select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">—</option>{[...db.suppliers].sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="field"><span>Invoice no.</span><input value={f.invoice} onChange={(e) => setF({ ...f, invoice: e.target.value })} /></label>
          <label className="field"><span>Notes</span><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
          <label className="field"><span>Date <DateFormatChoice fmt={dateFmt} /></span><DateInput value={f.date} max={today()} onChange={(v: any) => setF((x) => ({ ...x, date: v || x.date }))} aria-label="Delivery date" /></label>
          <label className="field"><span>Amount paid</span><input type="number" min="0" step="any" value={f.paid} onChange={(e) => setF({ ...f, paid: e.target.value })} /></label>
        </div>
        <div className="table-wrap invoice-sheet flat">
        <table className="lines stock-lines edit-lines">
          <thead><tr><th className="line-no">#</th>{editCols.map((k) => <ColTh key={k} cols={stockCols} id={k} className={`col-${k}${k === 'cost' ? ' num' : ''}`} style={{ '--col': COL_HUES[k] }}>{EDIT_LABEL[k]}</ColTh>)}<th aria-label="Actions" /></tr></thead>
          <tbody>
            {f.items.map((i: any, n: any) => (
              <tr key={i.key} className={'hued' + (i.removed ? ' line-removed' : i.orig == null ? ' new-line' : '')} style={lineStyle(i, n)}>
                <td className="line-no" aria-hidden="true"><span className="line-badge">{n + 1}</span></td>
                {editCols.map((k) => ({
                  medicine: <td key="medicine" data-label="Medicine" className="line-med col-medicine">{i.removed ? <s>{i.name}</s> : <MedicinePicker products={products} value={i.productId} onPick={(id: any) => pickMedicine(i, id)} placeholder="Search medicine…" />}
                  {!i.removed && i.orig != null && i.productId !== purchase.items[i.orig].productId && <small className="text-warn">was {purchase.items[i.orig].name}: its stock is taken back, this one is added</small>}
                  {!i.removed && i.orig == null && <small className="muted">added on this edit</small>}</td>,
                  batch: <td key="batch" data-label="Batch" className="col-batch"><input value={i.batch || ''} disabled={i.removed} onChange={(e) => setItem(i.key, { batch: e.target.value })} aria-label="Batch" /></td>,
                  expiry: <td key="expiry" data-label="Expiry" className="col-expiry"><DateInput value={i.expiry || ''} monthYear disabled={i.removed} onChange={(v: any) => setItem(i.key, { expiry: v })} aria-label="Expiry" /></td>,
                  qty: <td key="qty" data-label="Qty" className="col-qty"><input type="number" min="0" value={i.qty} disabled={i.removed} onChange={(e) => setItem(i.key, { qty: e.target.value })} aria-label="Quantity" />
                  {/* stock audit: the quantity is in single units (tablets), not the boxes on the invoice */}
                  {!i.removed && <small className="muted qty-unit">{unitOf(i)}s{packText(products.find((x: any) => x.id === i.productId), i.qty) ? ` = ${packText(products.find((x: any) => x.id === i.productId), i.qty)}` : ''}</small>}</td>,
                  cost: <td key="cost" data-label="Unit cost" className="num col-cost">{/* worked out from the line total (total ÷ quantity): not typed, as in Add Stock */}
                  {i.removed ? <span className="muted">removed</span> : <output className="unit-cost num" aria-label="Unit cost" title="Line total ÷ quantity">{costOf(i) > 0 ? fmt(costOf(i)) : '—'}</output>}</td>,
                  total: <td key="total" data-label="Line total" className="col-total"><input type="number" min="0" step="any" inputMode="decimal" placeholder="Total amount" className={i.by === 'total' ? 'typed' : ''} value={i.total} disabled={i.removed} onChange={(e) => setItem(i.key, { total: e.target.value })} aria-label="Line total" /></td>,
                }[k as 'medicine']))}
                <td className="line-x">{i.removed
                  ? <button data-act="change" type="button" className="btn sm ghost nowrap" onClick={() => setItem(i.key, { removed: false })}><RotateCcw size={13} />Undo</button>
                  : <button type="button" className="icon-btn" title="Remove this line" aria-label="Remove line" onClick={() => (i.orig == null ? setF((x) => ({ ...x, items: x.items.filter((y: any) => y.key !== i.key) })) : setItem(i.key, { removed: true }))}><Trash2 size={15} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div><button data-act="go" type="button" className="btn sm ghost" onClick={addItem}><Plus size={14} />Add an item</button> <small className="muted">A removed line takes its stock back out; an added line puts stock in. Stock already sold can't be taken back.</small></div>
        <label className="field"><span>Reason for the change (kept in the audit log)</span><input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. invoice quantity was 50 not 60; 2 items were missed" /></label>
        <div className="totals"><div className="row between"><span className="muted">Was</span><span className="num">{fmt(purchase.total)}</span></div><div className="row between grand"><span>New total</span><span className="num">{fmt(total)}</span></div></div>
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary">Save changes</button></div>
      </form>
    </Modal>
  );
}
