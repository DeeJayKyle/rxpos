// Correcting stock, selling units and changing a medicine's unit (split out, 2026-12; code unchanged)
import { typedPrice } from '../pricelog.ts';
import { useStore, put, audit, move } from '../store.tsx';
import { useEffect, useState, useMemo } from 'react';
import { lossOf, lossLimit, needsApproval, reasonReady, reasonNote } from '../stockcontrol.ts';
import { useManagerApproval, useApprovalBox, ReasonFields } from './ManagerApproval.tsx';
import { toast, ask } from '../feedback.tsx';
import { Modal, Empty } from '../ui.tsx';
import { DateInput } from '../fields.tsx';
import { formatQty } from '../money.ts';
import { packSlip, packText } from '../stockcount.ts';
import { soldLoose, unitPresets, unitChange, packsOf } from '../packs.ts';
import { UNITS } from '../pages/Inventory.tsx';


/** Admin & manager: edit an item's details and its batches (number, expiry, quantity) in one place */
export function InventoryEditor({ product, onClose }: any) {
  const { db, fmt, update, user, batchesOf, branchId, syncNow, can } = useStore();
  // stock audit (26 Nov 2026): the latest sales from the other tills first, and the "actual quantity" typed is what the
  // batch is set to, against its stock when saved (not when this was opened: a sale made meanwhile was counted twice)
  useEffect(() => { if (navigator.onLine) Promise.resolve(syncNow?.()).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const qtyNow = (r: any) => (batchesOf(product.id).find((b: any) => b.id === r.id)?.qty ?? r.qty);
  const [p, setP] = useState<any>(() => ({ name: product.name, generic: product.generic || '', form: product.form || '', cost: product.cost || 0, wholesale: product.wholesale || 0, price: product.price || 0, reorder: product.reorder || 0, shelf: product.shelf || '' }));
  const [rows, setRows] = useState(() => batchesOf(product.id).filter((b: any) => b.qty !== 0).map((b: any) => ({ ...b, newQty: b.qty, newBatch: b.batch, newExpiry: b.expiry || '' })));
  // stock review (27 Nov 2026): the reason is picked from a list, and a loss over the limit needs a manager's approval
  const [why, setWhy] = useState({ reason: '', note: '' });
  const setRow = (k: any, patch: any) => setRows((r: any) => r.map((x: any, n: any) => (n === k ? { ...x, ...patch } : x)));
  const unitName = String(product.unit || 'unit').toLowerCase();
  const qtyChanges = rows.filter((r: any) => r.touched && Math.round(Number(r.newQty) || 0) !== qtyNow(r)).map((r: any) => ({ ...r, qty: qtyNow(r) }));
  const editLoss = lossOf(qtyChanges.map((r: any) => ({ qty: Math.round(Number(r.newQty) || 0) - r.qty, cost: Number(r.cost) || Number(product.cost) || 0 })));
  const approvalWith = useManagerApproval();
  const approval = approvalWith(lossLimit(db.settings));
  const ap = useApprovalBox(approval, needsApproval(editLoss, db.settings, user, db));
  const save = async (e: any) => {
    e.preventDefault();
    if (qtyChanges.length && !reasonReady(why.reason, why.note)) return toast('Choose why the quantity changed (and say why for “Other”)', 'warn');
    const approvedBy = qtyChanges.length && ap.needed ? await ap.check() : null;
    if (qtyChanges.length && ap.needed && !approvedBy) return;
    const reason = reasonNote(why.reason, why.note);
    update((d: any) => {
      const cur = d.products.find((x: any) => x.id === product.id) || product;
      const num = (v: any) => Number(v) || 0;
      const next = { ...cur, ...p, cost: num(p.cost), wholesale: num(p.wholesale), price: num(p.price), reorder: num(p.reorder) };
      for (const k of ['price', 'wholesale']) if (next[k] !== (Number(cur[k]) || 0)) next[k] = typedPrice(next[k], db.settings, next.cost);
      put(d, 'products', next);
      if (next.price !== cur.price) audit(d, user, 'Price changed', `${cur.name}: ${fmt(cur.price)} → ${fmt(next.price)} (inventory edit)`, branchId);
      if (next.cost !== (Number(cur.cost) || 0)) audit(d, user, 'Cost changed', `${cur.name}: ${fmt(cur.cost || 0)} → ${fmt(next.cost)} (inventory edit)`, branchId);
      for (const r of rows) {
        if (!r.legacy && (r.newBatch !== r.batch || r.newExpiry !== (r.expiry || ''))) {
          const b = d.batches.find((x: any) => x.id === r.id);
          if (b) put(d, 'batches', { ...b, batch: r.newBatch.trim() || b.batch, expiry: r.newExpiry });
        }
        const diff = r.touched ? Math.round(Number(r.newQty) || 0) - qtyNow(r) : 0;
        if (diff) move(d, { productId: product.id, qty: diff, type: 'Inventory edit', note: reason, reason: why.reason, ...(approvedBy ? { approvedBy } : {}), user: user.name, batchId: r.legacy ? null : r.id, branchId });
      }
      audit(d, user, 'Inventory edited', `${next.name}${qtyChanges.length ? `: ${qtyChanges.map((r: any) => `${r.batch} ${r.qty}→${r.newQty}`).join(', ')} (${reason})${approvedBy ? ` · approved by ${approvedBy}` : ''}` : ''}`, branchId);
    });
    toast(`${p.name} saved`);
    onClose();
  };
  // roles review (30 Nov 2026): cost and selling prices need their own switches; without one the figure is shown, not changed
  const locked = (k: any) => (k === 'cost' && !can('costs.edit')) || ((k === 'price' || k === 'wholesale') && !can('prices.edit'));
  const f = (k: any, label: any, type = 'text') => <label className="field"><span>{label}</span><input type={type} step="any" value={p[k]} readOnly={locked(k)} title={locked(k) ? 'Your role may not change this' : undefined} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></label>;
  return (
    <Modal title={`Edit ${product.name}`} onClose={onClose} wide>
      <form onSubmit={save} className="stack">
        <div className="form-grid">
          {f('name', 'Name')}{f('generic', 'Generic name')}{f('form', 'Formulation')}{f('shelf', 'Shelf / location')}
          {f('cost', 'Cost price', 'number')}{f('wholesale', 'Wholesale price', 'number')}{f('price', 'Retail price', 'number')}{f('reorder', 'Reorder level', 'number')}
        </div>
        <h3>Batches at this branch</h3>
        <table className="lines">
          <thead><tr><th>Batch no.</th><th>Expiry</th><th className="num">System qty</th><th>Actual qty</th></tr></thead>
          <tbody>
            {rows.map((r: any, k: any) => (
              <tr key={r.id}>
                <td><input value={r.newBatch} disabled={r.legacy} onChange={(e) => setRow(k, { newBatch: e.target.value })} /></td>
                <td><DateInput monthYear value={r.newExpiry} disabled={r.legacy} onChange={(v: any) => setRow(k, { newExpiry: v })} /></td>
                <td className="num">{formatQty(qtyNow(r))} <small className="muted">{unitName}s</small></td>
                <td><input type="number" min="0" aria-label="Actual qty" value={r.newQty} onChange={(e) => setRow(k, { newQty: e.target.value, touched: true })} />
                  {(() => {
                    // stock is in single units: catch a figure typed in boxes, and say what a figure is in packs
                    const slip = r.touched && packSlip(product, r.newQty, qtyNow(r)), txt = packText(product, r.newQty);
                    if (slip) return <small className="text-warn">Counted by the {slip.pack.name.toLowerCase()}? {r.newQty} × {slip.pack.size} = {slip.units} {unitName}s. <button type="button" className="link-btn small" onClick={() => setRow(k, { newQty: String(slip.units) })}>Use {slip.units}</button></small>;
                    return txt ? <small className="muted">= {txt}</small> : null;
                  })()}</td>
              </tr>
            ))}
            {!rows.length && <Empty colSpan={4}>No stock at this branch. Use Add Stock to receive it.</Empty>}
          </tbody>
        </table>
        {qtyChanges.length > 0 && <>
          <ReasonFields reason={why.reason} note={why.note} onChange={(patch: any) => setWhy({ ...why, ...patch })} />
          {editLoss > 0 && <small className="muted">The quantity changes take {fmt(editLoss)} of stock off, at cost. For a stock take, use Stock count instead: it shows every difference for review first.</small>}
          {ap.needed && ap.fields(`A manager must approve taking off more than ${fmt(approval.limit)}`)}
        </>}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary" disabled={qtyChanges.length > 0 && ap.blocked}>Save</button></div>
      </form>
    </Modal>
  );
}


/**
 * Selling units for a medicine (Nov 2026, the owner's request): stock is always kept in its smallest unit (e.g.
 * tablets); a selling unit is a number of those (a pair, a half strip, a strip, a box) with its own retail and wholesale
 * price (blank = unit price × size). The admin also chooses which unit the till starts on and whether single units are
 * sold at all ("sold loose"). The till offers every unit set here; Add Stock can receive by them.
 */
export function PacksEditor({ product, onClose }: any) {
  const { update, user, branchId, fmt, can } = useStore();
  const [rows, setRows] = useState<any>(() => (product.packs?.length ? product.packs : []).map((k: any) => ({ ...k, price: k.price ?? '', wholesale: k.wholesale ?? '' })));
  const [sellAs, setSellAs] = useState(product.sellAs ?? null); // null = as Settings → Receipts & stock says
  const [loose, setLoose] = useState(soldLoose(product));
  const [changing, setChanging] = useState(false);
  const unit = product.unit || 'Unit';
  const set = (n: any, patch: any) => setRows((r: any) => r.map((x: any, i: any) => (i === n ? { ...x, ...patch } : x)));
  const presets = unitPresets({ packs: rows } as any);
  const addPreset = (k: any) => setRows((r: any) => (r.some((x: any) => x.name.trim().toLowerCase() === k.name.toLowerCase()) ? r : [...r, { name: k.name, size: k.size, price: '', wholesale: '' }]));
  const save = (e: any) => {
    e.preventDefault();
    const named = rows.filter((k: any) => String(k.name).trim());
    const bad = named.find((k: any) => !(Number(k.size) >= 2) || !Number.isInteger(Number(k.size)));
    if (bad) return toast(`${bad.name}: how many ${unit.toLowerCase()}s are in it? A whole number, 2 or more`, 'warn');
    const amt = (v: any) => (v === '' || v == null ? null : Number(v) || null);
    const packs = named.map((k: any) => ({ name: String(k.name).trim(), size: Number(k.size), price: amt(k.price), ...(amt(k.wholesale) ? { wholesale: amt(k.wholesale) } : {}) })).sort((a: any, b: any) => a.size - b.size); // smallest first, as the till lists them
    if (new Set<any>(packs.map((k: any) => k.name.toLowerCase())).size !== packs.length) return toast('Each selling unit needs its own name', 'warn');
    if (packs.some((k: any) => k.name.toLowerCase() === unit.toLowerCase())) return toast(`"${unit}" is the stock unit itself; name the pack differently`, 'warn');
    const start = sellAs && !packs.some((k: any) => k.name === sellAs) ? null : sellAs;
    if (!loose && !packs.length) return toast(`Add the units it is sold in, or tick "Sold loose" so single ${unit.toLowerCase()}s can be sold`, 'warn');
    if (!loose && start === '') return toast(`It isn't sold as single ${unit.toLowerCase()}s, so the till can't start on one`, 'warn');
    update((d: any) => {
      const cur = d.products.find((x: any) => x.id === product.id) || product;
      const { stock, totalStock, ...rest } = cur;
      put(d, 'products', { ...rest, packs, sellAs: start, loose });
      const words = [...(loose ? [`${unit} (single)`] : []), ...packs.map((k: any) => `${k.name} = ${k.size} ${unit}`)].join(', ');
      audit(d, user, 'Selling units changed', `${product.name}: ${words || 'none'}; the till starts on ${start === null ? 'the settings default' : start || unit}${loose ? '' : '; not sold loose'}`, branchId);
    });
    toast(`${product.name}: selling units saved`);
    onClose();
  };
  if (changing) return <UnitChange product={product} onClose={onClose} />;
  return (
    <Modal title={`Selling units – ${product.name}`} onClose={onClose} size="lg">
      <form className="stack" onSubmit={save}>
        <p className="muted small">Stock is counted in <strong>{unit}s</strong> ({fmt(product.price)} each). Add every unit the till may sell it by: a pair, a half strip, a strip, a box. Leave a price blank for {unit.toLowerCase()} price × size.</p>
        <div className="row gap wrap" role="group" aria-label="Add a ready-made unit">
          {presets.map((k) => <button data-act="plain" key={k.name} type="button" className="btn sm ghost" disabled={rows.some((x: any) => String(x.name).trim().toLowerCase() === k.name.toLowerCase())} title={k.note || (k.size ? `${k.size} ${unit.toLowerCase()}s` : 'Set the strip first')} onClick={() => addPreset(k)}>+ {k.name}{k.size ? ` (${k.size})` : ''}</button>)}
          <button data-act="plain" type="button" className="btn sm ghost" onClick={() => setRows((r: any) => [...r, { name: '', size: '', price: '', wholesale: '' }])}>+ Other</button>
        </div>
        <table className="lines units-table">
          <thead><tr><th>Till starts on</th><th>Unit</th><th>{unit}s in it</th><th>Retail price</th><th>Wholesale price</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            <tr>
              <td><input type="radio" name="sellAs" checked={sellAs === ''} disabled={!loose} onChange={() => setSellAs('')} aria-label={`Till starts on one ${unit}`} /></td>
              <td><label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={loose} onChange={(e) => { setLoose(e.target.checked); if (!e.target.checked && sellAs === '') setSellAs(null); }} />{unit} <span className="muted small">(sold loose)</span></label></td>
              <td data-label={`${unit}s in it`}>1</td><td data-label="Retail">{fmt(product.price)}</td><td data-label="Wholesale">{Number(product.wholesale) > 0 ? fmt(product.wholesale) : '—'}</td><td />
            </tr>
            {rows.map((k: any, n: any) => (
              <tr key={n}>
                <td><input type="radio" name="sellAs" checked={!!k.name && sellAs === String(k.name).trim()} disabled={!String(k.name).trim()} onChange={() => setSellAs(String(k.name).trim())} aria-label={`Till starts on ${k.name || 'this unit'}`} /></td>
                <td><input value={k.name} onChange={(e) => { if (sellAs && sellAs === String(k.name).trim()) setSellAs(e.target.value.trim()); set(n, { name: e.target.value }); }} placeholder="Strip / Pair / Box" aria-label="Unit name" /></td>
                <td data-label={`${unit}s in it`}><input type="number" min="2" step="1" value={k.size} onChange={(e) => set(n, { size: e.target.value })} aria-label={`${unit}s in it`} /></td>
                <td data-label="Retail"><input type="number" min="0" step="any" value={k.price} placeholder={String((product.price || 0) * (Number(k.size) || 0))} onChange={(e) => set(n, { price: e.target.value })} readOnly={!can('prices.edit')} aria-label="Retail price" /></td>
                <td data-label="Wholesale"><input type="number" min="0" step="any" value={k.wholesale} placeholder={String((product.wholesale || product.price || 0) * (Number(k.size) || 0))} onChange={(e) => set(n, { wholesale: e.target.value })} readOnly={!can('prices.edit')} aria-label="Wholesale price" /></td>
                <td><button type="button" className="icon-btn" aria-label={`Remove ${k.name || 'unit'}`} onClick={() => { if (sellAs === String(k.name).trim()) setSellAs(null); setRows((r: any) => r.filter((_: any, i: any) => i !== n)); }}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="row gap small"><input type="radio" name="sellAs" checked={sellAs === null} onChange={() => setSellAs(null)} />Till starts as Settings → Receipts & stock says (single units in retail, the largest pack in wholesale)</label>
        {can('stock.adjust') && <p className="muted small">Counted in the wrong unit (e.g. boxes when you sell tablets)? <button data-act="go" type="button" className="btn sm ghost" onClick={() => setChanging(true)}>Change unit of issue…</button></p>}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary">Save selling units</button></div>
      </form>
    </Modal>
  );
}


/**
 * Change the unit of issue (the unit stock is counted in), e.g. from Box to Tablet with 1 box = 100 tablets. Unlike
 * picking another "Stock unit" in the medicine form (a rename only), this converts: every batch in every branch gets
 * a "Unit change" movement, prices and cost are divided, the reorder level and pack sizes multiplied, the old unit is
 * kept as a pack at its old price, and the change is recorded so earlier sales count in the new unit (src/packs.ts).
 * Needs Adjust stock (and Medicines); written to the audit log.
 */
export function UnitChange({ product, onClose }: any) {
  const { db, update, user, branchId, fmt, can, batchesOf } = useStore();
  const from = product.unit || 'Unit';
  const [to, setTo] = useState(from === 'Tablet' ? '' : 'Tablet');
  const [factor, setFactor] = useState('');
  const [busy, setBusy] = useState(false);
  const f = Number(factor);
  const okFactor = Number.isInteger(f) && f >= 2;
  const lots = useMemo(() => (db.branches || []).flatMap((b: any) => batchesOf(product.id, b.id).filter((x: any) => x.qty).map((x: any) => ({ branchId: b.id, branch: b.name, batchId: x.legacy ? null : x.id, batch: x.batch, qty: x.qty }))), [db.branches, batchesOf, product.id]);
  const held = lots.reduce((a: any, l: any) => a + l.qty, 0);
  const allowed = can('stock.adjust') && can('medicines.manage');
  const go = async (e: any) => {
    e.preventDefault();
    if (!allowed) return toast('Changing the unit of issue needs the Adjust stock and Medicines permissions', 'warn');
    if (!String(to).trim()) return toast('Name the new unit', 'warn');
    if (!okFactor) return toast(`How many ${to || 'new unit'}s are in one ${from}? A whole number, 2 or more`, 'warn');
    if (!(await ask({ title: `Count ${product.name} in ${to}s?`, message: `1 ${from} = ${f} ${to}s. Stock ${formatQty(held)} ${from.toLowerCase()}s becomes ${formatQty(held * f)} ${to.toLowerCase()}s in ${new Set<any>(lots.map((l: any) => l.branchId)).size || 0} branch(es); the price ${fmt(product.price)} per ${from.toLowerCase()} becomes ${fmt(Number(product.price) / f)} per ${to.toLowerCase()}. Make sure every till has synced first: a sale still waiting on another device would be taken in the old unit.`, confirmText: 'Change unit' }))) return;
    setBusy(true);
    try {
      await update((d: any) => {
        d._everyBranch = true;
        const cur = d.products.find((x: any) => x.id === product.id) || product;
        const { stock, totalStock, ...rest } = cur;
        const at = new Date().toISOString();
        const r = unitChange(rest, { to: String(to).trim(), factor: f, lots, batches: d.batches, at, by: user.name, decimals: db.settings.decimals ?? 0 });
        put(d, 'products', r.product);
        for (const b of r.batches) put(d, 'batches', b);
        for (const m of r.moves) move(d, { ...m, ref: 'unit:' + product.id, user: user.name });
        audit(d, user, 'Unit of issue changed', `${product.name}: 1 ${from} = ${f} ${r.product.unit}; stock ${formatQty(held)} → ${formatQty(held * f)}; retail ${fmt(product.price)} → ${fmt(r.product.price)}; cost ${fmt(product.cost)} → ${fmt(r.product.cost)}; reorder ${product.reorder || 0} → ${r.product.reorder || 0}`, branchId);
      });
      toast(`${product.name} is now counted in ${to}s`, 'success', { sync: true });
      onClose();
    } catch (err: any) { toast(`Not changed: ${err.message}`, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Change unit of issue – ${product.name}`} onClose={onClose}>
      <form className="stack" onSubmit={go}>
        <p className="muted small">Now counted in <strong>{from}s</strong>: {formatQty(held)} in stock, {fmt(product.price)} each. To sell single {to ? to.toLowerCase() : 'tablet'}s, convert the stock: each batch is multiplied, the prices and cost divided, and the {from.toLowerCase()} stays on sale as a pack at its old price.</p>
        <div className="form-grid">
          <label className="field"><span>New unit</span><input value={to} onChange={(e) => setTo(e.target.value)} list="unit-names" placeholder="Tablet" required /></label>
          <label className="field"><span>{to || 'New unit'}s in one {from}</span><input type="number" min="2" step="1" value={factor} onChange={(e) => setFactor(e.target.value)} placeholder="e.g. 100" required /></label>
        </div>
        <datalist id="unit-names">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        {okFactor && to && <div className="card small">
          <div>Stock: {formatQty(held)} {from.toLowerCase()}s → <strong>{formatQty(held * f)} {to.toLowerCase()}s</strong></div>
          <div>Retail: {fmt(product.price)} → <strong>{fmt(Number(product.price) / f)}</strong> per {to.toLowerCase()} · cost {fmt(product.cost)} → {fmt(Number(product.cost) / f)}</div>
          <div>Reorder level: {product.reorder || 0} → {(Number(product.reorder) || 0) * f} · packs: {[...packsOf(product).map((k: any) => `${k.name} ${k.size} → ${k.size * f}`), `${from} = ${f} (new)`].join(', ')}</div>
        </div>}
        {!allowed && <p className="text-warn small">Needs the Adjust stock and Medicines permissions.</p>}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="change" className="btn primary" disabled={busy || !allowed}>{busy ? 'Changing…' : 'Change unit'}</button></div>
      </form>
    </Modal>
  );
}
