import { useMemo, useState } from 'react';
import { showDate, showDateTime, friendlyWord } from '../showdate.ts';
import { useOlderHistory, olderNote } from '../history.ts';
import { localDate } from '../dates.ts';
import { deadStock } from '../deadstock.ts';
import { useNavigate, useLocation } from 'react-router-dom';
import { ShoppingBag, PackageX, ClipboardList, MessageCircle, Printer, PackageCheck, Download, SlidersHorizontal, Settings2 } from 'lucide-react';
import { DataTable } from '../datatable.tsx';
import { lostDemand, unstockedAsks } from '../missed.ts';
import { useStore, uid, now, put, del, audit, downloadFile, toCSV, normalizePhone, supplierPrices, MAIN_BRANCH } from '../store.tsx';
import { Tabs, Empty, Modal, Stat, StatusPill } from '../ui.tsx';
import { toast, ask } from '../feedback.tsx';
import { whatsappLink } from '../cloud.ts';
import { computeReorderLevels, useLevelsDue, levelsSeen, applyReorderLevels, reorderSettings } from '../reorder.ts';
import { validQty, roundToPack, supplierRule, planOrders, nextStatus } from '../poPlan.ts';
import { mainPack } from '../packs.ts';
import { unitsUsed } from '../kits.ts';
import { isApprover } from '../stockcontrol.ts';

/** '3 boxes of 10' */
const packCount = (q: any, pk: any) => { const n = Math.ceil(q / pk.size), w = pk.name.toLowerCase(); return `${n} ${n === 1 ? w : /(s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's'} of ${pk.size}`; };

/** Smart reorder suggestions, dead stock and purchase orders. */
export default function Reorder() {
  const { db, products, fmt, update, user, branchId, branch, can, numberFor, syncCfg } = useStore();
  const navigate = useNavigate();
  const s = db.settings;
  const location = useLocation();
  const [tab, setTab] = useState(() => (location.state?.tab === 'orders' ? 'orders' : 'reorder'));
  const [window_, setWindow] = useState(30);
  const [lead, setLead] = useState(s.leadDays || 7);
  const [cover, setCover] = useState(s.coverDays || 30);
  const [deadDays, setDeadDays] = useState(s.deadDays || 90);
  const [picked, setPicked] = useState<any>({});
  const [viewPo, setViewPo] = useState<any>(null);
  const levelsDue = useLevelsDue();
  const [levelsOff, setLevelsOff] = useState<Set<string>>(new Set()); // medicines left out of the preview
  const [levels, setLevels] = useState<any>(null); // preview of automatic reorder levels
  const [from, setFrom] = useState('cheapest'); // buy each medicine from its cheapest or its last supplier
  const [chosenSup, setChosenSup] = useState<any>({}); // productId → supplierId picked by hand
  const [qtyEdit, setQtyEdit] = useState<any>({}); // productId → quantity typed by hand (text, checked before use)
  const [setup, setSetup] = useState(false); // the days, the supplier rule and how it is worked out
  const [roundPacks, setRoundPacks] = useState(false); // round order quantities up to whole packs
  const [plan, setPlan] = useState<any>(null); // the orders about to be created, shown before anything is saved

  // 2026-12 audit, fault 4: 60 and 90 days, and dead stock, go back further than some devices keep
  const older = useOlderHistory(db, syncCfg, localDate(new Date(Date.now() - (tab === 'dead' ? Math.max(window_, deadDays) : window_) * 864e5)), ['sales']);
  const salesList = older.db.sales;
  // Sales velocity per product at this branch, and last sale date
  const velocity = useMemo(() => {
    const since = Date.now() - window_ * 864e5;
    const sold = new Map<any, any>(), lastSale = new Map<any, any>();
    for (const sale of salesList) {
      if (sale.status === 'refunded' || (sale.branchId || MAIN_BRANCH) !== branchId) continue;
      const t = new Date(sale.date).getTime();
      for (const [id, qty] of sale.items.flatMap(unitsUsed)) { // a kit counts the medicines it used (src/kits.ts)
        if (t >= since) sold.set(id, (sold.get(id) || 0) + qty);
        if (!lastSale.has(id) || lastSale.get(id) < sale.date) lastSale.set(id, sale.date);
      }
    }
    return { sold, lastSale };
  }, [salesList, branchId, window_]);
  // "asked for, we had none" notes from the till (src/missed.ts): lost demand counts with the sales
  const askedSince = new Date(Date.now() - window_ * 864e5).toISOString();
  const asked = useMemo(() => lostDemand(db.missedSales, { since: askedSince, branchId }), [db.missedSales, branchId, window_]); // eslint-disable-line react-hooks/exhaustive-deps
  const unstocked = useMemo(() => unstockedAsks(db.missedSales, { since: askedSince, branchId }), [db.missedSales, branchId, window_]); // eslint-disable-line react-hooks/exhaustive-deps

  // Last supplier & cost for each product (from purchases)
  const lastBuy = useMemo(() => {
    const m = new Map<any, any>();
    for (const p of [...db.purchases].sort((a, b) => String(a.date).localeCompare(String(b.date))))
      for (const i of p.items) m.set(i.productId, { supplierId: p.supplierId, supplierName: p.supplierName, cost: i.cost, date: p.date });
    return m;
  }, [db.purchases]);
  const prices = useMemo(() => supplierPrices(db.purchases), [db.purchases]);
  /** Where to buy a medicine: picked by hand, else its cheapest (or last) supplier */
  const buyFor = (pid: any) => {
    const list = prices.get(pid) || [];
    const hand = chosenSup[pid] && list.find((x: any) => x.supplierId === chosenSup[pid]);
    return hand || (from === 'cheapest' ? list[0] : null) || lastBuy.get(pid);
  };

  const suggestions = useMemo(() => products.map((p: any) => {
    const missed = asked.get(p.id);
    const perDay = ((velocity.sold.get(p.id) || 0) + (missed?.qty || 0)) / window_;
    const daysLeft = perDay > 0 ? p.stock / perDay : Infinity;
    const target = Math.ceil(perDay * (Number(lead) + Number(cover)));
    const qty = Math.max(0, target - Math.max(p.stock, 0), p.stock <= (p.reorder || 0) && perDay === 0 && p.reorder ? p.reorder * 2 - p.stock : 0);
    return { p, perDay, daysLeft, qty, missed, buy: buyFor(p.id), options: prices.get(p.id) || [] };
  }).filter((r: any) => r.qty > 0 && (r.p.stock > 0 || r.perDay > 0) && (r.daysLeft <= Number(lead) + Number(cover) || r.p.stock <= (r.p.reorder || 0)))
    .sort((a: any, b: any) => a.daysLeft - b.daysLeft), [products, velocity, asked, window_, lead, cover, lastBuy, prices, from, chosenSup]); // eslint-disable-line react-hooks/exhaustive-deps

  // idle since its last sale or, when later, its last delivery: a medicine that came yesterday is not dead stock
  const dead = useMemo(() => deadStock(products, velocity.lastSale, { batches: db.batches, movements: db.movements, branchId, days: deadDays }), [products, velocity, db.batches, db.movements, branchId, deadDays]);

  const noSale = db._window?.W ? 'No recent sale' : 'Never'; // this device doesn't hold every sale ever made
  /** The quantity to order: the suggestion, or what was typed (null when what was typed is not a whole number ≥ 1) */
  const qtyOf = (r: any) => {
    const q = qtyEdit[r.p.id] !== undefined ? validQty(qtyEdit[r.p.id]) : r.qty;
    return q == null ? null : roundPacks ? roundToPack(q, mainPack(r.p)?.size) : q;
  };
  const chosen = suggestions.filter((r: any) => picked[r.p.id] ?? true);
  const badQty = chosen.filter((r: any) => qtyOf(r) == null);
  const handPicked = chosen.filter((r: any) => chosenSup[r.p.id]).length;

  // Show the orders first, grouped by the supplier actually chosen for each medicine; nothing is saved until Create
  const reviewPOs = () => {
    if (!chosen.length) return;
    if (badQty.length) { toast(`Fix the order quantity for ${badQty[0].p.name}${badQty.length > 1 ? ` and ${badQty.length - 1} more` : ''}`, 'error'); return; }
    setPlan(planOrders(chosen.map((r: any) => ({ ...r, qty: qtyOf(r) })), db.suppliers));
  };
  // Branch requests (27 Nov 2026, from the SmarterPOS review): someone who isn't a manager sends the orders as requests;
  // a manager (or administrator) approves each one, which makes it an ordinary draft order. Nothing reaches a supplier
  // until someone sends it.
  const approver = isApprover(user, db);
  const createPOs = () => {
    if (!plan?.length) return;
    const lines = plan.reduce((a: any, o: any) => a + o.lines.length, 0);
    update((d: any) => {
      for (const o of plan) {
        put(d, 'purchaseOrders', {
          id: uid(), number: numberFor(d, 'PO'), date: now(), status: approver ? 'Draft' : 'Requested', branchId,
          supplierId: o.supplierId, supplierName: db.suppliers.find((x: any) => x.id === o.supplierId)?.name || 'Any supplier', createdBy: user.name,
          ...(approver ? {} : { requestedBy: user.name }),
          items: o.lines.map((l: any) => ({ productId: l.productId, name: l.name, qty: l.qty, cost: l.cost })),
        });
      }
      audit(d, user, approver ? 'Purchase orders created' : 'Stock requested', `${plan.length} order(s), ${lines} lines`, branchId);
    });
    setPlan(null);
    toast(approver ? `${plan.length} draft purchase order${plan.length === 1 ? '' : 's'} created. Nothing was sent to suppliers.` : `${plan.length} request${plan.length === 1 ? '' : 's'} sent to the manager to approve. Nothing was sent to suppliers.`);
    setTab('orders');
  };
  const approvePo = (po: any) => {
    const next = { ...po, status: 'Draft', approvedBy: user.name, approvedAt: now() };
    update((d: any) => { put(d, 'purchaseOrders', next); audit(d, user, 'Stock request approved', `${po.number}${po.requestedBy ? ` from ${po.requestedBy}` : ''}`, branchId); });
    setViewPo((v: any) => (v && v.id === po.id ? next : v));
    toast(`${po.number} approved: it is now a draft order`);
  };

  const poText = (po: any) => `Purchase order ${po.number} from ${s.name}${branch && db.branches.length > 1 ? ' – ' + branch.name : ''}\n` +
    po.items.map((i: any) => `• ${i.name} × ${i.qty}`).join('\n') + `\nPlease confirm availability and prices. Thank you.`;
  const orders = db.purchaseOrders.filter((po: any) => (po.branchId || MAIN_BRANCH) === branchId);
  const deadValue = dead.reduce((a: any, r: any) => a + r.value, 0);

  return (
    <div className="page">
      <div className="page-head"><div><h1>Reorder & dead stock</h1><div className="sub">{branch?.name} · worked out from your sales</div></div></div>
      <div className="stats">
        <Stat label="Need reordering" value={suggestions.length} icon={ShoppingBag} tone="amber" sub={`cover ${Number(lead) + Number(cover)} days`} />
        <Stat label="Est. order value" value={fmt(chosen.reduce((a: any, r: any) => a + (qtyOf(r) || 0) * (r.buy?.cost || r.p.cost || 0), 0))} sub={`${chosen.length} picked · estimate`} />
        <Stat label="Dead stock" value={dead.length} icon={PackageX} tone="red" sub={`${fmt(deadValue)} tied up`} />
        <Stat label="Open purchase orders" value={orders.filter((o: any) => o.status !== 'Received').length} icon={ClipboardList} tone="violet" />
      </div>
      <Tabs tabs={[['reorder', 'Reorder suggestions'], ['dead', 'Dead stock'], ['orders', 'Purchase orders']]} value={tab} onChange={setTab} />
      {tab !== 'orders' && olderNote(older) && <p className={older.state === 'offline' ? 'notice warn-notice small' : 'muted small'} role="status">{olderNote(older)}{older.state === 'offline' ? '. Until then these figures are too low' : ''}</p>}

      {tab === 'reorder' && (
        <>
          <div className="row gap reorder-acts">
            <button data-act="plain" type="button" className="btn ghost" aria-expanded={setup} aria-controls="order-settings" onClick={() => setSetup((x) => !x)}><Settings2 size={16} />Order settings</button>
            <small className="muted">{window_} days of sales · arrives in {Number(lead) || 0} days · enough for {Number(cover) || 0} days</small>
            <span className="grow" />
            {can('medicines.manage') && <button data-act="change" className="btn ghost" onClick={() => { setLevelsOff(new Set()); setLevels(computeReorderLevels({ ...db, sales: salesList }, products, db.settings, branchId)); }}><SlidersHorizontal size={16} />Set reorder levels from sales</button>}
            <button data-act="view" className="btn primary" disabled={!chosen.length} onClick={reviewPOs}><ClipboardList size={16} />{approver ? 'Review orders' : 'Review the request'} ({chosen.length})</button>
          </div>
          {levelsDue.length > 0 && !levels && <div className="notice info-notice row between gap wrap" data-testid="levels-due"><span>{levelsDue.length === 1 ? '1 reorder level no longer fits' : `${levelsDue.length} reorder levels no longer fit`} how fast the medicine sells. Nothing changes until you approve it.</span>
            <span className="row gap"><button data-act="view" type="button" className="btn sm" onClick={() => { setLevelsOff(new Set()); setLevels(levelsDue); }}>Review</button><button data-act="plain" type="button" className="btn sm ghost" onClick={() => levelsSeen(update)}>Not this week</button></span></div>}
          {levels && (() => { const c = reorderSettings(db.settings); const picked = levels.filter((r: any) => !levelsOff.has(r.p.id)); return (
            <Modal title="Reorder levels from sales" onClose={() => setLevels(null)} wide>
              <p className="muted small">Level = average daily sales over the last {c.days} days × (lead time {c.lead} + safety {c.safety} days). Only medicines that sold are changed. Untick any you want to leave as they are.</p>
              <div className="table-wrap max-h-50">
                <table>
                  <thead><tr><th><input type="checkbox" aria-label="All medicines" checked={!levelsOff.size} onChange={(e) => setLevelsOff(new Set(e.target.checked ? [] : levels.map((r: any) => r.p.id)))} /></th><th>Medicine</th><th className="num">Sold ({c.days} d)</th><th className="num">Per day</th><th className="num">Now</th><th className="num">New level</th></tr></thead>
                  <tbody>
                    {levels.map((r: any) => <tr key={r.p.id}><td><input type="checkbox" aria-label={`Change ${r.p.name}`} checked={!levelsOff.has(r.p.id)} onChange={(e) => setLevelsOff((o) => { const n = new Set(o); if (e.target.checked) n.delete(r.p.id); else n.add(r.p.id); return n; })} /></td><td>{r.p.name}</td><td className="num">{r.sold}</td><td className="num">{r.perDay.toFixed(1)}</td><td className="num">{r.p.reorder || 0}</td><td className="num"><strong>{r.level}</strong></td></tr>)}
                    {!levels.length && <Empty colSpan={6}>All reorder levels already match recent sales.</Empty>}
                  </tbody>
                </table>
              </div>
              <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setLevels(null)}>Cancel</button>
                <button data-act="go" className="btn primary" disabled={!picked.length} onClick={() => { applyReorderLevels(update, user, branchId, picked); toast(`${picked.length} reorder level${picked.length === 1 ? '' : 's'} updated`); setLevels(null); }}>Apply {picked.length} change{picked.length === 1 ? '' : 's'}</button></div>
            </Modal>); })()}
          {plan && (
            <Modal title={`Review ${plan.length} purchase order${plan.length === 1 ? '' : 's'}`} onClose={() => setPlan(null)} wide>
              <p className="muted small">Grouped by {supplierRule(from, handPicked)}. Costs are estimates from past purchases; confirm prices with each supplier. The orders are saved as drafts and are not sent to anyone.</p>
              <div className="po-plan scroll-55">
                {plan.map((o: any) => (
                  <section key={o.supplierId || 'none'} className="card po-plan-group" aria-label={`Order for ${o.supplierName}`}>
                    <div className="row gap"><strong className="grow">{o.supplierName}</strong><span className="muted small">{o.lines.length} line{o.lines.length === 1 ? '' : 's'}</span><strong>{fmt(o.total)}</strong></div>
                    {!o.supplierId && <p className="text-warn small">⚠ These medicines have no past supplier. Choose a supplier on the order before sending it.</p>}
                    <table><thead><tr><th>Medicine</th><th className="num">Qty</th><th className="num">Est. cost</th><th className="num">Line total</th></tr></thead>
                      <tbody>{o.lines.map((l: any) => <tr key={l.productId}><td>{l.name}</td><td className="num">{l.qty}</td><td className="num">{l.priced ? fmt(l.cost) : <span className="text-warn">No price yet</span>}</td><td className="num">{fmt(l.qty * l.cost)}</td></tr>)}</tbody>
                    </table>
                    {o.unpriced > 0 && <small className="text-warn">⚠ {o.unpriced} line{o.unpriced === 1 ? ' has' : 's have'} no known price; the total leaves {o.unpriced === 1 ? 'it' : 'them'} out.</small>}
                  </section>
                ))}
              </div>
              <p className="num"><strong>Estimated total {fmt(plan.reduce((a: any, o: any) => a + o.total, 0))}</strong></p>
              <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setPlan(null)}>Back</button>
                <button data-act="send" className="btn primary" onClick={createPOs}><ClipboardList size={16} />{approver ? `Create ${plan.length} draft order${plan.length === 1 ? '' : 's'}` : `Send ${plan.length} request${plan.length === 1 ? '' : 's'} to the manager`}</button></div>
            </Modal>
          )}
          <div className="card order-settings" id="order-settings" hidden={!setup}>
            <div className="row gap wrap">
            <label className="field"><span>Sales history</span><select value={window_} onChange={(e) => setWindow(Number(e.target.value))}><option value={30}>Last 30 days</option><option value={60}>Last 60 days</option><option value={90}>Last 90 days</option></select></label>
            <label className="field"><span>Supplier lead time (days)</span><input type="number" min="0" value={lead} onChange={(e) => setLead(e.target.value)} /></label>
            <label className="field"><span>Order enough for (days)</span><input type="number" min="1" value={cover} onChange={(e) => setCover(e.target.value)} /></label>
            </div>
          <div className="row gap">
            <span className="muted small">Order each medicine from</span>
            <Tabs tabs={[['cheapest', 'Cheapest supplier'], ['last', 'Last supplier']]} value={from} onChange={(v: any) => { setFrom(v); setChosenSup({}); }} />
            <label className="check small"><input type="checkbox" checked={roundPacks} onChange={(e) => setRoundPacks(e.target.checked)} /> Round up to whole packs</label>
          </div>
          <details className="explain">
            <summary>How the order quantity is worked out</summary>
            <p>Two different signals: the <b>reorder level</b> is a fixed number set on each medicine (Medicine list or "Set reorder levels from sales"); it drives the
              "Low stock" alerts. The <b>suggestion</b> here is a forecast from real sales at this branch:</p>
            <p><b>Order qty</b> = sells per day (last {window_} days) × (lead time {Number(lead) || 0} + cover {Number(cover) || 0} days) − in stock, rounded up.
              Sells per day includes customers turned away while it was out of stock ("Customer asked: note it" at the till).
              A medicine with no sales in that window but at or below its reorder level is suggested at 2 × reorder level − in stock. Listed when the stock lasts
              {' '}{Number(lead) + Number(cover)} days or less, or is at or below the reorder level.</p>
          </details>
          </div>
          <div className="card table-wrap">
            <DataTable id="reorder" className="phone-rows" wrapClass="dt-inner" inHead rows={suggestions} rowKey={(r: any) => r.p.id} csv={false} downloads={<button data-act="file" className="btn ghost tool-btn" title="Download as a spreadsheet (CSV)" onClick={() => downloadFile('reorder.csv', toCSV(chosen.map((r: any) => ({ medicine: r.p.name, inStock: r.p.stock, soldPerDay: r.perDay.toFixed(2), daysLeft: isFinite(r.daysLeft) ? Math.floor(r.daysLeft) : '', orderQty: qtyOf(r) ?? '', supplier: r.buy?.supplierName || '', lastCost: r.buy?.cost || r.p.cost }))), 'text/csv')}><Download size={16} /><span className="tool-label">CSV</span></button>} empty="Stock levels look healthy. Nothing needs ordering." columns={[
              { id: 'pick', label: 'Order', fixed: true, noExport: true, render: (r: any) => <input type="checkbox" aria-label={`Order ${r.p.name}`} checked={picked[r.p.id] ?? true} onChange={(e) => setPicked({ ...picked, [r.p.id]: e.target.checked })} /> },
              { id: 'name', label: 'Medicine', sortBy: (r: any) => r.p.name, render: (r: any) => <strong>{r.p.name}</strong> },
              { id: 'stock', label: 'In stock', num: true, sortBy: (r: any) => r.p.stock, render: (r: any) => r.p.stock },
              { id: 'asked', label: 'Asked, none in stock', num: true, sortBy: (r: any) => r.missed?.qty || 0, render: (r: any) => (r.missed ? <span className="text-warn" title={`Customers asked ${r.missed.times} time${r.missed.times === 1 ? '' : 's'} while it was out of stock (last ${String(r.missed.last).slice(0, 10)}); counted in Sells / day`}>{r.missed.qty}</span> : <span className="muted">—</span>) },
              { id: 'perDay', label: 'Sells / day', num: true, sortBy: (r: any) => r.perDay, render: (r: any) => r.perDay.toFixed(1) },
              { id: 'daysLeft', label: 'Days left', num: true, sortBy: (r: any) => (isFinite(r.daysLeft) ? r.daysLeft : 1e9), tdClass: (r: any) => (r.daysLeft <= Number(lead) ? 'text-danger' : 'text-warn'), render: (r: any) => (isFinite(r.daysLeft) ? Math.floor(r.daysLeft) : '—') },
              { id: 'buy', label: 'Buy from', sortBy: (r: any) => r.buy?.supplierName || '', render: (r: any) => <>
                      {/* G3: each supplier's last price as a chip, the cheapest marked; a tap uses that supplier and price */}
                      {r.options.length > 1 ? (
                        <div className="price-chips" role="radiogroup" aria-label={`Supplier for ${r.p.name}`}>
                          {r.options.map((o: any, n: any) => (
                            <button key={o.supplierId} type="button" role="radio" aria-checked={r.buy?.supplierId === o.supplierId} className={'price-chip' + (r.buy?.supplierId === o.supplierId ? ' on' : '') + (n === 0 ? ' cheapest' : '')}
                              title={`Last bought ${showDate(o.date)}`} onClick={() => setChosenSup({ ...chosenSup, [r.p.id]: o.supplierId })}>
                              <span>{o.supplierName}</span><b className="num">{fmt(o.cost)}</b>{n === 0 && <small>Cheapest</small>}
                            </button>
                          ))}
                        </div>
                      ) : r.buy?.supplierName || <span className="muted">—</span>}
                      {r.options.length > 1 && r.buy && r.buy.cost > r.options[0].cost && <small className="text-warn"> {fmt(r.buy.cost - r.options[0].cost)} more than {r.options[0].supplierName}</small>}
              </> },
              { id: 'qty', label: 'Order qty', num: true, sortBy: (r: any) => qtyOf(r) ?? 0, render: (r: any) => (() => { const q = qtyOf(r), pk = mainPack(r.p); return (<>
                      <input type="number" inputMode="numeric" min="1" step="1" className={'qty-input' + (q == null ? ' invalid' : '')} aria-invalid={q == null} aria-label={`Order quantity for ${r.p.name}`}
                        value={qtyEdit[r.p.id] ?? r.qty} onChange={(e) => setQtyEdit({ ...qtyEdit, [r.p.id]: e.target.value })} />
                      {q == null ? <small className="text-danger block">Whole number, 1 or more</small>
                        : <small className="muted block">{q !== r.qty ? `suggested ${r.qty}` : ''}{pk && q !== r.qty ? ' · ' : ''}{pk ? packCount(q, pk) : ''}</small>}
                    </>); })() },
              { id: 'cost', label: 'Est. cost', num: true, sortBy: (r: any) => (qtyOf(r) ?? 0) * (r.buy?.cost || r.p.cost || 0), render: (r: any) => (qtyOf(r) == null ? '—' : fmt(qtyOf(r) * (r.buy?.cost || r.p.cost || 0))) },
            ]} />
          </div>
          {unstocked.length > 0 && (
            <div className="card missed-asks" aria-label="Asked for, not stocked">
              <div className="card-head"><h3><PackageX size={17} />Customers asked for these, which you don't stock</h3></div>
              <small className="muted">Noted at the till in the last {window_} days. Add the ones worth stocking to the medicine list.</small>
              <ul className="chip-list">{unstocked.slice(0, 20).map((x) => <li key={x.name} className="chip">{x.name} <b>× {x.times}</b></li>)}</ul>
            </div>
          )}
        </>
      )}

      {tab === 'dead' && (
        <>
          <div className="card row gap">
            <label className="field"><span>Not sold for at least (days)</span><input type="number" min="7" value={deadDays} onChange={(e) => setDeadDays(Number(e.target.value) || 90)} /></label>
            <p className="muted grow">Consider returning these to the supplier, discounting them, or moving them to a branch where they sell.</p>
          </div>
          <div className="card table-wrap">
            <DataTable id="dead-stock" className="phone-rows" wrapClass="dt-inner" rows={dead} rowKey={(r: any) => r.p.id} csv="dead-stock" empty="No dead stock. Everything is moving." columns={[
              { id: 'name', label: 'Medicine', sortBy: (r: any) => r.p.name, render: (r: any) => <strong>{r.p.name}</strong> },
              { id: 'last', label: 'Last sold', sortBy: (r: any) => r.last || '', csv: (r: any) => r.last || noSale, render: (r: any) => (r.last ? showDate(r.last) : noSale) },
              { id: 'arrived', label: 'Last delivery', sortBy: (r: any) => r.arrived || '', render: (r: any) => (r.arrived ? showDate(r.arrived) : '—') },
              { id: 'idle', label: 'Days idle', num: true, sortBy: (r: any) => r.idle, csv: (r: any) => (isFinite(r.idle) ? r.idle : ''), render: (r: any) => (isFinite(r.idle) ? r.idle : '—') },
              { id: 'stock', label: 'In stock', num: true, sortBy: (r: any) => r.p.stock, render: (r: any) => r.p.stock },
              { id: 'expiry', label: 'Next expiry', sortBy: (r: any) => r.p.expiry || '', render: (r: any) => showDate(r.p.expiry) || '—' },
              { id: 'value', label: 'Value (cost)', num: true, sortBy: (r: any) => r.value, render: (r: any) => fmt(r.value) },
            ]} />
          </div>
        </>
      )}

      {tab === 'orders' && (
        <div className="card table-wrap">
          <DataTable id="purchase-orders" className="phone-rows" wrapClass="dt-inner" rows={orders} csv="purchase-orders"
            empty={<>No purchase orders yet. Create them from the reorder suggestions and send them to your suppliers. <button type="button" className="link-btn" onClick={() => setTab('reorder')}>See what to reorder</button></>} columns={[
              { id: 'number', label: 'Order', key: 'number', render: (po: any) => <strong>{po.number}</strong> },
              { id: 'date', label: 'Date', key: 'date', render: (po: any) => friendlyWord(po.date) || showDate(po.date) },
              { id: 'supplier', label: 'Supplier', key: 'supplierName' },
              { id: 'lines', label: 'Lines', num: true, sortBy: (po: any) => po.items.length, render: (po: any) => po.items.length },
              { id: 'status', label: 'Status', key: 'status', render: (po: any) => <StatusPill status={po.status} /> },
              { id: 'value', label: 'Est. value', num: true, sortBy: (po: any) => po.items.reduce((a: any, i: any) => a + i.qty * (i.cost || 0), 0), render: (po: any) => fmt(po.items.reduce((a: any, i: any) => a + i.qty * (i.cost || 0), 0)) },
              { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (po: any) => <>
                <button data-act="view" className="btn sm ghost" onClick={() => setViewPo(po)}>Open</button>
                {po.status === 'Requested' && approver && <button data-act="go" className="btn sm primary" onClick={() => approvePo(po)}>Approve</button>}
                {po.status !== 'Received' && po.status !== 'Requested' && <button data-act="go" className="btn sm primary" onClick={() => navigate('/add-stock', { state: { po } })}><PackageCheck size={14} />Receive</button>}
              </> },
            ]} />
        </div>
      )}

      {viewPo && (() => {
        const supplier = db.suppliers.find((x: any) => x.id === viewPo.supplierId);
        const phone = normalizePhone(supplier?.phone);
        // Printing or opening WhatsApp does not mean the order reached the supplier: marking it sent is a separate, deliberate step
        const next = nextStatus(viewPo.status);
        const markSent = async () => {
          if (!next || !(await ask({ title: `Mark ${viewPo.number} as sent?`, message: `Only do this once ${viewPo.supplierName} has the order.`, confirmText: 'Mark as sent' }))) return;
          const po = { ...viewPo, status: next, sentAt: now(), sentBy: user.name };
          update((d: any) => { put(d, 'purchaseOrders', po); audit(d, user, 'Purchase order marked sent', `${viewPo.number} to ${viewPo.supplierName}`, branchId); });
          setViewPo(po);
          toast(`${viewPo.number} marked as sent`);
        };
        return (
          <Modal title={`Purchase order ${viewPo.number}`} onClose={() => setViewPo(null)} wide>
            <div className="print-area po-doc">
              <h2>{s.name}</h2>
              <p>Purchase order <strong>{viewPo.number}</strong> · {showDate(viewPo.date)}<br />To: {viewPo.supplierName}</p>
              <table>
                <thead><tr><th>#</th><th>Medicine</th><th className="num">Qty</th><th className="num">Last cost</th><th className="num">Total</th></tr></thead>
                <tbody>{viewPo.items.map((i: any, n: any) => <tr key={n}><td>{n + 1}</td><td>{i.name}</td><td className="num">{i.qty}</td><td className="num">{fmt(i.cost)}</td><td className="num">{fmt(i.qty * i.cost)}</td></tr>)}</tbody>
              </table>
              <p className="num"><strong>Estimated total {fmt(viewPo.items.reduce((a: any, i: any) => a + i.qty * i.cost, 0))}</strong></p>
            </div>
            {/* the order's timeline (from RxPos Pro): each step with who and when */}
            <ol className="po-timeline no-print" aria-label="This order's steps">
              {[['Requested', viewPo.requestedBy ? `${viewPo.requestedBy}` : '', viewPo.createdAt || viewPo.date, !!viewPo.requestedBy],
                ['Approved', viewPo.approvedBy || '', viewPo.approvedAt, !!viewPo.approvedBy || viewPo.status !== 'Requested'],
                ['Sent', viewPo.sentBy || '', viewPo.sentAt, viewPo.status === 'Sent' || viewPo.status === 'Received'],
                ['Received', '', viewPo.receivedAt, viewPo.status === 'Received']].filter((_x: any, i: number) => i > 0 || !!viewPo.requestedBy).map(([k, who, at, done]: any) => (
                <li key={k} className={done ? 'done' : ''}><i aria-hidden="true" /><strong>{k}</strong><small className="muted">{done ? [who, at ? showDate(String(at).slice(0, 10)) : ''].filter(Boolean).join(' · ') || 'Done' : 'Not yet'}</small></li>
              ))}
            </ol>
            <p className="muted small no-print">Status: <StatusPill status={viewPo.status} />{viewPo.requestedBy ? ` · requested by ${viewPo.requestedBy}` : ''}{viewPo.approvedBy ? ` · approved by ${viewPo.approvedBy}` : ''}{viewPo.sentAt ? ` · marked sent ${showDateTime(viewPo.sentAt)}${viewPo.sentBy ? ' by ' + viewPo.sentBy : ''}` : ''}. Printing or opening WhatsApp does not change the status.</p>
            <div className="form-actions no-print">
              {viewPo.status !== 'Received' && <button data-act="stop" className="btn danger" onClick={async () => (await ask({ title: 'Delete this purchase order?', danger: true, confirmText: 'Delete' })) && (update((d: any) => del(d, 'purchaseOrders', viewPo.id)), setViewPo(null))}>Delete</button>}
              <a data-act="send" className={'btn ghost' + (phone.length < 12 ? ' disabled-link' : '')} href={phone.length >= 12 ? whatsappLink(phone, poText(viewPo)) : undefined} target="_blank" rel="noreferrer" title={phone.length < 12 ? 'Add the supplier’s phone number first' : ''}><MessageCircle size={16} />WhatsApp to supplier</a>
              <button data-act="view" className="btn ghost" onClick={() => window.print()}><Printer size={16} />Print</button>
              {viewPo.status === 'Requested' && approver && <button data-act="go" className="btn primary" onClick={() => approvePo(viewPo)}>Approve</button>}
              {next && <button data-act="send" className="btn primary" onClick={markSent}>Mark as sent</button>}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}
