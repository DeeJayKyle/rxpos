import { moveBeforeExpiry } from '../branchexpiry.ts';
import { friendlyDate } from '../showdate.ts';
import { count as countOf } from '../plural.ts';
import { useMemo, useState } from 'react';
import { HandHelping, Building2, Truck, PackageCheck, Send, MapPin, Clock, Tag, ChevronDown } from 'lucide-react';
import { DataTable } from '../datatable.tsx';
import { useStore, today, dayOf, uid, now, put, move, audit, allocate, batchValue, MAIN_BRANCH } from '../store.tsx';
import { Modal, Tabs, Empty, SearchBox } from '../ui.tsx';
import { toast, ask, askText } from '../feedback.tsx';
import { friendlyDateTime } from '../showdate.ts';
import { BranchesNow } from '../components/BranchesNow.tsx';
import { REQUESTED, requestsFor, linesToSend, lowHere, stillAsked } from '../branchrequests.ts';
import { isKit } from '../kits.ts';
import { branchesFor } from '../branchrights.ts';
import { ToggleRow } from '../components/SettingsKit.tsx';
import { branchPricesOn, branchPriceOf, branchReorderOf, withBranchPrice, withBranchReorder, hoursOf, openNow, withBranchHours } from '../branchrules.ts';

/** Every branch side by side. Branches themselves are added and removed by the RxPOS owner (owner console). */
export default function Branches() {
  const { db, stockIndex, fmt, branchId, setBranchId, batchesOf, can, saveSettings, update, user } = useStore() as any;
  const month = today().slice(0, 7);
  const [hoursFor, setHoursFor] = useState<any>(null);  // { b, open, close } a branch's opening hours being edited
  const [rulesFor, setRulesFor] = useState<any>(null);  // a branch whose own prices and alert levels are being edited
  const mine = branchesFor(db.users.find((u: any) => u.id === user?.id) || user, db.branches); // where this person works
  const mayRules = can('prices.edit') || can('inventory.edit');
  const saveHours = async () => {
    const { b, open, close } = hoursFor;
    if (open && close && open === close) return toast('Opening and closing times are the same', 'warn');
    await saveSettings(withBranchHours(db.settings, b.id, open, close));
    update((d: any) => audit(d, user, 'Branch hours changed', `${b.name}: ${open || close ? `${open || '—'} to ${close || '—'}` : 'cleared'}`, b.id));
    toast(`Opening hours saved for ${b.name}`);
    setHoursFor(null);
  };
  const togglePrices = async (on: boolean) => {
    await saveSettings({ ...db.settings, branchPrices: on });
    update((d: any) => audit(d, user, 'Settings changed', `Own prices at each branch: ${on ? 'on' : 'off'}`, branchId));
    toast(on ? 'Each branch can now have its own prices' : 'Every branch charges the usual prices again (branch prices are kept)');
  };

  const stats = useMemo(() => {
    return db.branches.map((b: any) => {
      let stockValue = 0, expired = 0, low = 0;
      for (const p of db.products) {
        const q = stockIndex.product.get(b.id + '|' + p.id) || 0;
        if (q > 0) { const v = batchValue(p, batchesOf, b.id); stockValue += v.value; expired += v.expired; }
        if (!isKit(p) && (stockIndex.product.has(b.id + '|' + p.id) || branchReorderOf(p, b.id) != null) && q <= (branchReorderOf(p, b.id) ?? (Number(p.reorder) || 0))) low++; // this branch's alert level (1.46); only medicines it has stocked, not the whole catalogue
      }
      const sales = db.sales.filter((s: any) => s.status !== 'refunded' && (s.branchId || MAIN_BRANCH) === b.id);
      const todays = sales.filter((s: any) => dayOf(s.date) === today());
      const monthly = sales.filter((s: any) => dayOf(s.date).slice(0, 7) === month);
      // 2026-12 audit: stock sent and not yet received was in no branch's total
      const coming = db.transfers.filter((t: any) => t.toId === b.id && t.status === 'In transit').reduce((a: number, t: any) => a + (t.items || t.lines || []).reduce((x: number, l: any) => x + (Number(l.qty) || 0) * (Number(l.cost) || Number(db.products.find((p: any) => p.id === (l.productId || l.id))?.cost) || 0), 0), 0);
      return { ...b, coming, stockValue, expired, low, today: todays.reduce((a: any, s: any) => a + s.total, 0), todayN: todays.length, month: monthly.reduce((a: any, s: any) => a + s.total, 0) };
    });
  }, [db.branches, db.products, db.sales, db.transfers, stockIndex, batchesOf, month]);

  const totals = stats.reduce((a: any, b: any) => ({ today: a.today + b.today, month: a.month + b.month, stock: a.stock + b.stockValue, coming: a.coming + b.coming, expired: a.expired + b.expired }), { today: 0, month: 0, stock: 0, expired: 0, coming: 0 });

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Branches</h1><div className="sub">This device works as <strong>{db.branches.find((b: any) => b.id === branchId)?.name}</strong></div></div>
      </div>
      <BranchesNow stock={stats} />
      <p className="muted small">This month{stats.length > 1 ? ', all branches' : ''}: <strong>{fmt(totals.month)}</strong>{totals.expired > 0 && <> · {fmt(totals.expired)} of expired stock is not counted</>}{totals.coming > 0 && <> · {fmt(totals.coming)} more between branches</>}</p>
      <div className="branch-grid">
        {stats.map((b: any) => (
          <details key={b.id} className={'card fold branch-card' + (b.id === branchId ? ' current' : '')}>
            <summary><h3><Building2 size={18} />{b.name}</h3>{b.id === branchId && <span className="badge ok">This device</span>}<ChevronDown size={18} className="fold-chev" aria-hidden="true" /></summary>
            {b.address && <p className="muted small"><MapPin size={12} /> {b.address}</p>}
            <div className="kv"><span>Today</span><strong>{fmt(b.today)}</strong><small className="muted">{countOf(b.todayN, 'sale')}</small></div>
            <div className="kv"><span>This month</span><strong>{fmt(b.month)}</strong></div>
            <div className="kv"><span>Stock value</span><strong>{fmt(b.stockValue)}</strong>{b.expired > 0 && <small className="muted">+ {fmt(b.expired)} expired</small>}</div>
            {b.coming > 0 && <div className="kv"><span>On its way here</span><strong>{fmt(b.coming)}</strong><small className="muted">not in the stock value yet</small></div>}
            <div className="kv"><span>Low / out of stock</span><strong className={b.low ? 'text-warn' : ''}>{b.low}</strong></div>
            <BranchHours settings={db.settings} b={b} onEdit={can('settings.manage') ? () => setHoursFor({ b, ...hoursOf({ branchHours: db.settings.branchHours }, b.id) }) : null} />
            {mayRules && <button data-act="plain" className="btn sm ghost" onClick={() => setRulesFor(b)}><Tag size={14} />Prices & alert levels</button>}
            {b.id !== branchId && mine.some((x: any) => x.id === b.id) && <button data-act="go" className="btn sm ghost" onClick={async () => (await ask({ title: `Switch this device to ${b.name}?`, message: 'Sales, stock and receipts on this device will be recorded for that branch.', confirmText: 'Switch' })) && (setBranchId(b.id), toast(`This device now works as ${b.name}`))}>Use on this device</button>}
          </details>
        ))}
      </div>
      {db.branches.length > 1 && can('settings.manage') && (
        <div className="card settings-card branch-rules">
          <ToggleRow icon={Tag} label="Own prices at each branch" desc="Off: every branch charges each medicine's usual price. On: a branch can have its own retail price for a medicine (set under Prices & alert levels). Wholesale prices and packs with their own price stay the same everywhere." checked={branchPricesOn(db.settings)} onChange={togglePrices} />
        </div>
      )}
      <p className="muted small">To add, rename or remove a branch, contact your RxPOS provider.</p>
      {hoursFor && (
        <Modal title={<><Clock size={18} /> Opening hours: {hoursFor.b.name}</>} onClose={() => setHoursFor(null)}>
          <p className="muted small">The till shows when this branch is closed, and a reminder to count the cash comes 30 minutes before closing. Leave both empty to use the pharmacy's closing time{db.settings.closingTime ? ` (${db.settings.closingTime})` : ''}.</p>
          <div className="form-grid">
            <label className="field"><span>Opens</span><input type="time" value={hoursFor.open} onChange={(e) => setHoursFor({ ...hoursFor, open: e.target.value })} /></label>
            <label className="field"><span>Closes</span><input type="time" value={hoursFor.close} onChange={(e) => setHoursFor({ ...hoursFor, close: e.target.value })} /></label>
          </div>
          <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setHoursFor(null)}>Cancel</button><button data-act="go" className="btn primary" onClick={saveHours}>Save hours</button></div>
        </Modal>
      )}
      {rulesFor && <BranchRules b={rulesFor} onClose={() => setRulesFor(null)} />}
    </div>
  );
}

/** A branch's opening hours on its card, and whether it is open now */
function BranchHours({ settings, b, onEdit }: any) {
  const h = hoursOf(settings, b.id), own = !!settings?.branchHours?.[b.id];
  const open = openNow(h);
  return (
    <div className="kv branch-hours"><span><Clock size={12} /> Hours</span>
      <strong>{h.open || h.close ? `${h.open || '—'} to ${h.close || '—'}` : 'Not set'}</strong>
      {open != null && <small className={'badge ' + (open ? 'ok' : 'warn')}>{open ? 'Open now' : 'Closed now'}</small>}
      {!own && h.close && <small className="muted">pharmacy closing time</small>}
      {onEdit && <button data-act="change" className="btn sm ghost" aria-label={`Opening hours for ${b.name}`} onClick={onEdit}>Edit</button>}
    </div>
  );
}

/** A branch's own retail prices (when the setting is on) and stock alert levels, medicine by medicine; saved together
 *  and audited. An empty box means the medicine's usual price or level. */
function BranchRules({ b, onClose }: any) {
  const { db, fmt, can, update, user } = useStore() as any;
  const [q, setQ] = useState('');
  const [edits, setEdits] = useState<Record<string, { price?: string; reorder?: string }>>({});
  const pricesOn = branchPricesOn(db.settings), mayPrice = pricesOn && can('prices.edit'), mayLevel = can('inventory.edit');
  const meds = useMemo(() => db.products.filter((p: any) => !isKit(p)), [db.products]);
  const own = meds.filter((p: any) => branchPriceOf(p, b.id) != null || branchReorderOf(p, b.id) != null || edits[p.id]);
  const ql = q.trim().toLowerCase();
  const found = ql ? meds.filter((p: any) => !own.includes(p) && `${p.name} ${p.generic || ''} ${p.barcode || ''}`.toLowerCase().includes(ql)).slice(0, 8) : [];
  const val = (p: any, k: 'price' | 'reorder') => edits[p.id]?.[k] ?? String((k === 'price' ? branchPriceOf(p, b.id) : branchReorderOf(p, b.id)) ?? '');
  const set = (p: any, k: 'price' | 'reorder', v: string) => setEdits((e) => ({ ...e, [p.id]: { ...e[p.id], [k]: v } }));
  const save = async () => {
    const out: any[] = [], notes: string[] = [];
    for (const [id, e] of Object.entries(edits)) {
      const cur = db.products.find((x: any) => x.id === id);
      if (!cur) continue;
      let next = cur;
      if (mayPrice && e.price !== undefined) {
        const v = e.price.trim() === '' ? '' : Number(e.price.replace(/,/g, ''));
        if (v !== '' && !(v > 0)) return toast(`${cur.name}: a price is more than 0 (leave it empty for the usual price)`, 'warn');
        next = withBranchPrice(next, b.id, v);
        if (branchPriceOf(next, b.id) !== branchPriceOf(cur, b.id)) notes.push(`${cur.name}: price ${branchPriceOf(cur, b.id) != null ? fmt(branchPriceOf(cur, b.id)) : 'usual'} → ${branchPriceOf(next, b.id) != null ? fmt(branchPriceOf(next, b.id)) : `usual (${fmt(cur.price)})`}`);
      }
      if (mayLevel && e.reorder !== undefined) {
        const v = e.reorder.trim() === '' ? '' : Number(e.reorder);
        if (v !== '' && !(v >= 0)) return toast(`${cur.name}: an alert level is 0 or more`, 'warn');
        next = withBranchReorder(next, b.id, v);
        if (branchReorderOf(next, b.id) !== branchReorderOf(cur, b.id)) notes.push(`${cur.name}: alert level ${branchReorderOf(cur, b.id) ?? 'usual'} → ${branchReorderOf(next, b.id) ?? `usual (${cur.reorder || 0})`}`);
      }
      if (next !== cur) out.push(next);
    }
    if (!notes.length) { onClose(); return; }
    await update((d: any) => {
      for (const p of out) put(d, 'products', p);
      audit(d, user, 'Branch prices and alert levels changed', `${b.name}: ${notes.slice(0, 8).join('; ')}${notes.length > 8 ? `; and ${notes.length - 8} more` : ''}`, b.id);
    });
    toast(`Saved for ${b.name}: ${notes.length} change${notes.length === 1 ? '' : 's'}`);
    onClose();
  };
  const row = (p: any) => (
    <tr key={p.id}>
      <td>{p.name}</td>
      <td className="num muted">{fmt(p.price)}</td>
      <td><input type="number" min="0" step="any" aria-label={`${p.name} price at ${b.name}`} placeholder="Usual" disabled={!mayPrice} value={val(p, 'price')} onChange={(e) => set(p, 'price', e.target.value)} /></td>
      <td className="num muted">{p.reorder || 0}</td>
      <td><input type="number" min="0" step="1" aria-label={`${p.name} alert level at ${b.name}`} placeholder="Usual" disabled={!mayLevel} value={val(p, 'reorder')} onChange={(e) => set(p, 'reorder', e.target.value)} /></td>
    </tr>
  );
  return (
    <Modal title={<><Tag size={18} /> Prices & alert levels: {b.name}</>} onClose={onClose} wide>
      <p className="muted small">Leave a box empty to use the medicine's usual price or alert level. {pricesOn ? 'Own prices apply to retail sales at this branch only.' : 'Own prices are off: turn on "Own prices at each branch" on this page to set them.'}</p>
      <div className="picker">
        <SearchBox value={q} onChange={setQ} placeholder="Search a medicine to set for this branch…" />
        {found.length > 0 && <div className="picker-list">{found.map((p: any) => (
          <button key={p.id} type="button" onClick={() => { setEdits((e) => ({ ...e, [p.id]: e[p.id] || {} })); setQ(''); }}>{p.name} <small className="muted">usual {fmt(p.price)} · alert at {p.reorder || 0}</small></button>
        ))}</div>}
      </div>
      <table className="lines branch-rules-table">
        <thead><tr><th>Medicine</th><th className="num">Usual price</th><th>Price here</th><th className="num">Usual alert</th><th>Alert here</th></tr></thead>
        <tbody>
          {own.map(row)}
          {!own.length && <Empty colSpan={5}>No medicine has its own price or alert level at {b.name}. Search above to set one.</Empty>}
        </tbody>
      </table>
      <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary" onClick={save}>Save</button></div>
    </Modal>
  );
}

/** Send stock to another branch (leaves now, "in transit"), and receive incoming transfers. */
export function Transfers() {
  const { db, products, update, user, branchId, batchesOf, stockIndex, numberFor } = useStore();
  const [tab, setTab] = useState('incoming');
  const [creating, setCreating] = useState<any>(null);
  const [q, setQ] = useState('');
  const others = db.branches.filter((b: any) => b.id !== branchId);
  const name = (id: any) => db.branches.find((b: any) => b.id === id)?.name || '—';
  // 1.56: a branch asks for stock; the other approves it by sending it, or declines (src/branchrequests.ts)
  const isAsk = (t: any) => [REQUESTED, 'Declined', 'Cancelled'].includes(t.status);
  const incoming = db.transfers.filter((t: any) => t.toId === branchId && !isAsk(t));
  const outgoing = db.transfers.filter((t: any) => t.fromId === branchId && !isAsk(t));
  const asked = db.transfers.filter((t: any) => isAsk(t) && (t.fromId === branchId || t.toId === branchId));
  const toAnswer = requestsFor(db, branchId).length;
  const list = tab === 'incoming' ? incoming : tab === 'requests' ? asked : outgoing;
  const stockAt = (b: any, id: any) => stockIndex.product.get(b + '|' + id) || 0;
  const [asking, setAsking] = useState<any>(null); // { fromId, note, lines }
  const [askQ, setAskQ] = useState('');
  const askMatches = askQ ? products.filter((p: any) => !isKit(p) && `${p.name} ${p.barcode}`.toLowerCase().includes(askQ.toLowerCase())).slice(0, 8) : [];
  const addLow = () => {
    const low = lowHere(products, stockAt, branchId, asking.fromId).filter((l) => !asking.lines.some((x: any) => x.productId === l.productId));
    if (!low.length) return toast(`Nothing low here that ${name(asking.fromId)} can spare`);
    setAsking({ ...asking, lines: [...asking.lines, ...low] });
  };
  const sendRequest = async () => {
    const lines = asking.lines.filter((l: any) => Number(l.qty) > 0);
    if (!lines.length) return toast('Add at least one medicine', 'warn');
    let no = '';
    try {
      await update((d: any) => {
        no = numberFor(d, 'TR');
        put(d, 'transfers', { id: uid(), number: no, date: now(), fromId: asking.fromId, toId: branchId, status: REQUESTED, requestedBy: user.name, note: asking.note, items: lines.map((l: any) => ({ productId: l.productId, name: l.name, qty: Number(l.qty), alloc: [] })) });
        audit(d, user, 'Stock requested', `${no} from ${name(asking.fromId)}: ${lines.length} lines`, branchId);
      });
    } catch (e: any) { return toast('Not sent: ' + e.message, 'error'); }
    toast(`${no} sent to ${name(asking.fromId)}`); setAsking(null); setTab('requests');
  };
  const answer = async (t: any, status: string, title: string) => {
    const why = await askText({ title, message: status === 'Declined' ? `${name(t.toId)} will see your reason.` : `${name(t.fromId)} will no longer see it as waiting.`, confirmText: status === 'Declined' ? 'Decline' : 'Cancel request', cancelText: 'Back', minLength: status === 'Declined' ? 3 : 0 });
    if (why == null) return;
    try {
      await update((d: any) => {
        const cur = stillAsked(d, t.id); if (!cur) throw new Error('it was already answered');
        put(d, 'transfers', { ...cur, status, answeredBy: user.name, answeredAt: now(), answer: why });
        audit(d, user, `Stock request ${status.toLowerCase()}`, `${t.number}${why ? ': ' + why : ''}`, branchId);
      });
    } catch (e: any) { return toast('Nothing was changed: ' + e.message, 'warn'); }
    toast(`${t.number} ${status.toLowerCase()}`);
  };
  const approve = (t: any) => setCreating({ toId: t.toId, note: t.note || '', request: t, lines: linesToSend(t, (id) => products.find((p: any) => p.id === id)?.stock || 0) });

  const send = async () => {
    const lines = creating.lines.filter((l: any) => Number(l.qty) > 0);
    if (!creating.toId) return toast('Choose the branch to send to', 'warn');
    if (!lines.length) return toast('Add at least one medicine', 'warn');
    for (const l of lines) {
      const have = products.find((p: any) => p.id === l.productId)?.stock || 0;
      if (Number(l.qty) > have) return toast(`Only ${have} ${l.name} in stock`, 'error');
    }
    const t: any = { id: uid(), number: '', date: now(), fromId: branchId, toId: creating.toId, status: 'In transit', sentBy: user.name, note: creating.note, items: [] };
    const from = creating.request;
    if (from) Object.assign(t, { id: from.id, number: from.number, requestedBy: from.requestedBy, requestedAt: from.date, requestedItems: from.items.map((i: any) => ({ productId: i.productId, name: i.name, qty: i.qty })), answeredBy: user.name, answeredAt: now() });
    try { await update((d: any) => {
      if (from && !stillAsked(d, from.id)) throw new Error('this request was already answered');
      if (!from) t.number = numberFor(d, 'TR'); // step 7: counted with the transfer
      for (const l of lines) {
        const alloc = allocate(batchesOf(l.productId), Number(l.qty), { allowExpired: false });
        t.items.push({ productId: l.productId, name: l.name, qty: Number(l.qty), alloc });
        for (const a of alloc) move(d, { productId: l.productId, qty: -a.qty, type: 'Transfer out', ref: `${t.number} → ${name(t.toId)}`, user: user.name, batchId: a.batchId, branchId });
      }
      put(d, 'transfers', t);
      audit(d, user, 'Stock transfer sent', `${t.number} to ${name(t.toId)}: ${lines.length} lines${from ? `, asked for by ${from.requestedBy}` : ''}`, branchId);
    }); } catch (e: any) { return toast('Nothing was sent: ' + e.message, 'error'); }
    toast(`${t.number} sent to ${name(t.toId)}`);
    setCreating(null);
    setTab('outgoing');
  };

  const receive = async (t: any) => {
    const received: any = await new Promise((resolve) => setReceiving({ t, qty: Object.fromEntries(t.items.map((i: any, n: any) => [n, i.qty])), resolve }));
    if (!received) return;
    // received once only (stock audit, 26 Nov 2026): a second press, or a second device at this branch receiving the
    // same transfer, put the stock in twice. The transfer as it is now decides.
    let already = false;
    await update((d: any) => {
      const cur = d.transfers.find((x: any) => x.id === t.id);
      if (!cur || cur.status !== 'In transit') { already = true; return; }
      t.items.forEach((i: any, n: any) => {
        let left = Number(received[n]) || 0;
        for (const a of i.alloc) { // receive into the same batches that were sent (same expiry)
          const qty = Math.min(a.qty, left);
          if (qty > 0) move(d, { productId: i.productId, qty, type: 'Transfer in', ref: `${t.number} ← ${name(t.fromId)}`, user: user.name, batchId: a.batchId, branchId });
          left -= qty;
        }
      });
      const short = t.items.map((i: any, n: any) => i.qty - (Number(received[n]) || 0)).reduce((a: any, b: any) => a + b, 0);
      put(d, 'transfers', { ...t, status: short > 0 ? 'Received (short)' : 'Received', receivedBy: user.name, receivedAt: now(), receivedQty: received });
      audit(d, user, 'Stock transfer received', `${t.number} from ${name(t.fromId)}${short > 0 ? ` – ${short} units short` : ''}`, branchId);
    });
    if (already) return toast(`${t.number} was already received; nothing was added`, 'warn');
    toast(`${t.number} received into stock`);
  };
  const [receiving, setReceiving] = useState<any>(null);

  // 1.57: stock that will expire here but would sell at another branch (src/branchexpiry.ts); only a suggestion
  const toMove = useMemo(() => (others.length ? moveBeforeExpiry({ products, batchesOf, branchId, others, stockAt, sales: db.sales }) : []), [products, db.sales, branchId, stockIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const sendAll = (toId: string) => setCreating({ toId, note: 'Moved before it expires', lines: toMove.filter((x: any) => x.toId === toId).map((x: any) => ({ productId: x.p.id, name: x.p.name, qty: x.qty })) });

  const matches = q ? products.filter((p: any) => p.stock > 0 && `${p.name} ${p.barcode}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Stock Transfers</h1><div className="sub">{incoming.filter((t: any) => t.status === 'In transit').length} incoming waiting to be received{toAnswer > 0 && ` · ${toAnswer} request${toAnswer === 1 ? '' : 's'} to answer`}</div></div>
        <div className="row gap"><button data-act="send" className="btn ghost" disabled={!others.length} onClick={() => setAsking({ fromId: others[0]?.id || '', note: '', lines: [] })}><HandHelping size={16} />Ask for stock</button>
        <button data-act="go" className="btn primary" disabled={!others.length} onClick={() => setCreating({ toId: others[0]?.id || '', note: '', lines: [] })}><Send size={16} />New transfer</button></div>
      </div>
      {!others.length && <div className="notice">Transfers need a second branch. Ask your RxPOS provider to add one.</div>}
      {toMove.length > 0 && <details className="card" data-testid="move-before-expiry" open={toMove.length <= 5}>
        <summary><strong>{toMove.length === 1 ? '1 medicine will expire here but sells' : `${toMove.length} medicines will expire here but sell`} at another branch</strong></summary>
        <div className="table-wrap"><table><thead><tr><th>Medicine</th><th>Expires</th><th>Better at</th><th className="num">Send</th></tr></thead>
          <tbody>{toMove.slice(0, 30).map((x: any) => <tr key={x.p.id}><td>{x.p.name}<br /><small className="muted">{x.spare} likely left over here</small></td><td>{friendlyDate(x.expiry)}</td><td>{name(x.toId)}<br /><small className="muted">sells about {Math.round(x.there * 30)} a month there, {Math.round(x.here * 30)} here</small></td><td className="num">{x.qty}</td></tr>)}</tbody></table></div>
        <div className="form-actions">{[...new Set<string>(toMove.map((x: any) => x.toId))].map((id) => <button key={id} data-act="send" type="button" className="btn sm" onClick={() => sendAll(id)}><Send size={14} />Send to {name(id)}…</button>)}</div>
        <small className="muted">Worked out from the last 60 days of sales. You can change the quantities before sending.</small>
      </details>}
      <Tabs tabs={[['incoming', 'Incoming'], ['outgoing', 'Sent'], ['requests', toAnswer ? `Requests (${toAnswer})` : 'Requests']]} value={tab} onChange={setTab} />
      <DataTable id={'transfers-' + tab} className="phone-rows" rows={list} sort={['date', -1]} resetKey={tab} empty={tab === 'requests' ? 'No branch has asked for stock. Press Ask for stock to request some from another branch.' : tab === 'incoming' ? 'Nothing on its way to this branch. Stock another branch sends here shows up to receive.' : 'Nothing sent yet. Press New transfer to send stock to another branch.'} columns={[
        { id: 'number', label: 'Transfer', key: 'number', render: (t: any) => <><strong>{t.number}</strong><br /><small className="muted">by {t.sentBy || t.requestedBy}</small></> },
        { id: 'date', label: 'Date', key: 'date', render: (t: any) => (friendlyDateTime(t.date)) },
        { id: 'branch', label: tab === 'requests' ? 'Request' : tab === 'incoming' ? 'From' : 'To', sortBy: (t: any) => name(tab === 'incoming' ? t.fromId : t.toId), render: (t: any) => (tab === 'requests' ? (t.toId === branchId ? `You asked ${name(t.fromId)}` : `${name(t.toId)} asks you`) : name(tab === 'incoming' ? t.fromId : t.toId)) },
        { id: 'items', label: 'Items', sortBy: (t: any) => t.items.length, csv: (t: any) => t.items.map((i: any) => `${i.name} ×${i.qty}`).join(', '), render: (t: any) => t.items.map((i: any) => `${i.name} ×${i.qty}`).join(', ') },
        { id: 'status', label: 'Status', key: 'status', render: (t: any) => <span className={'badge ' + (['In transit', REQUESTED].includes(t.status) ? 'warn' : t.status === 'Received' ? 'ok' : t.status === 'Cancelled' ? '' : 'danger')}>{t.status}</span> },
        ...(tab === 'requests' ? [{ id: 'answer', label: 'Reason', key: 'answer', render: (t: any) => t.answer || t.note || '—' }] : []),
        { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (t: any) => tab === 'requests' ? t.status === REQUESTED && (t.fromId === branchId
          ? <><button data-act="send" className="btn sm primary" onClick={() => approve(t)}><Send size={14} />Send it…</button><button data-act="stop" className="btn sm ghost" onClick={() => answer(t, 'Declined', `Decline ${t.number}?`)}>Decline</button></>
          : <button data-act="plain" className="btn sm ghost" onClick={() => answer(t, 'Cancelled', `Cancel ${t.number}?`)}>Cancel request</button>) : tab === 'incoming' && t.status === 'In transit' && <button data-act="go" className="btn sm primary" onClick={() => receive(t)}><PackageCheck size={14} />Receive</button> },
      ]} />

      {creating && (
        <Modal title={<><Truck size={18} /> {creating.request ? `Send ${creating.request.number} to ${name(creating.toId)}` : 'New stock transfer'}</>} onClose={() => setCreating(null)} wide>
          <div className="form-grid">
            <label className="field"><span>From</span><input value={name(branchId)} disabled /></label>
            <label className="field"><span>To branch</span>
              <select value={creating.toId} disabled={!!creating.request} onChange={(e) => setCreating({ ...creating, toId: e.target.value })}>{others.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="field"><span>Note</span><input value={creating.note} onChange={(e) => setCreating({ ...creating, note: e.target.value })} /></label>
          </div>
          <div className="picker">
            <SearchBox value={q} onChange={setQ} placeholder="Search medicine to send…" />
            {matches.length > 0 && <div className="picker-list">{matches.map((p: any) => (
              <button key={p.id} type="button" onClick={() => { setCreating((c: any) => ({ ...c, lines: c.lines.some((l: any) => l.productId === p.id) ? c.lines : [...c.lines, { productId: p.id, name: p.name, qty: 1 }] })); setQ(''); }}>
                {p.name} <small className="muted">{p.stock} here · {stockIndex.product.get(creating.toId + '|' + p.id) || 0} at {name(creating.toId)}</small>
              </button>))}</div>}
          </div>
          <table className="lines">
            <thead><tr><th>Medicine</th><th>Available</th><th>Send</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {creating.lines.map((l: any, i: any) => (
                <tr key={l.productId}><td>{l.name}{l.asked != null && <small className="muted"> · asked for {l.asked}</small>}</td><td>{products.find((p: any) => p.id === l.productId)?.stock}</td>
                  <td><input type="number" min="1" value={l.qty} onChange={(e) => setCreating((c: any) => ({ ...c, lines: c.lines.map((x: any, j: any) => (j === i ? { ...x, qty: e.target.value } : x)) }))} /></td>
                  <td><button className="icon-btn" aria-label="Remove this line" title="Remove this line" onClick={() => setCreating((c: any) => ({ ...c, lines: c.lines.filter((_: any, j: any) => j !== i) }))}>×</button></td></tr>
              ))}
              {!creating.lines.length && <Empty colSpan={4}>Search above to add the medicines to send</Empty>}
            </tbody>
          </table>
          <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setCreating(null)}>Cancel</button><button data-act="send" className="btn primary" onClick={send}><Send size={16} />Send stock</button></div>
        </Modal>
      )}

      {asking && (
        <Modal title={<><HandHelping size={18} /> Ask another branch for stock</>} onClose={() => setAsking(null)} wide>
          <div className="form-grid">
            <label className="field"><span>Ask</span><select value={asking.fromId} onChange={(e) => setAsking({ ...asking, fromId: e.target.value })}>{others.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="field"><span>Note</span><input value={asking.note} onChange={(e) => setAsking({ ...asking, note: e.target.value })} /></label>
          </div>
          <div className="row gap wrap"><div className="picker grow">
            <SearchBox value={askQ} onChange={setAskQ} placeholder="Search a medicine to ask for…" />
            {askMatches.length > 0 && <div className="picker-list">{askMatches.map((p: any) => <button key={p.id} type="button" onClick={() => { setAsking((c: any) => ({ ...c, lines: c.lines.some((l: any) => l.productId === p.id) ? c.lines : [...c.lines, { productId: p.id, name: p.name, qty: 1 }] })); setAskQ(''); }}>{p.name} <small className="muted">{p.stock} here · {stockAt(asking.fromId, p.id)} at {name(asking.fromId)}</small></button>)}</div>}
          </div><button type="button" data-act="plain" className="btn ghost" onClick={addLow}>Add what is low here</button></div>
          <table className="lines">
            <thead><tr><th>Medicine</th><th>Here</th><th>At {name(asking.fromId)}</th><th>Ask for</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {asking.lines.map((l: any, i: any) => <tr key={l.productId}><td>{l.name}</td><td>{stockAt(branchId, l.productId)}</td><td className={Number(l.qty) > stockAt(asking.fromId, l.productId) ? 'text-warn' : ''}>{stockAt(asking.fromId, l.productId)}</td>
                <td><input type="number" min="1" aria-label={`Ask for ${l.name}`} value={l.qty} onChange={(e) => setAsking((c: any) => ({ ...c, lines: c.lines.map((x: any, j: any) => (j === i ? { ...x, qty: e.target.value } : x)) }))} /></td>
                <td><button className="icon-btn" aria-label="Remove this line" onClick={() => setAsking((c: any) => ({ ...c, lines: c.lines.filter((_: any, j: any) => j !== i) }))}>×</button></td></tr>)}
              {!asking.lines.length && <Empty colSpan={5}>Search above, or add what is low here</Empty>}
            </tbody>
          </table>
          <p className="muted small">No stock moves until {name(asking.fromId)} sends it.</p>
          <div className="form-actions"><button data-act="plain" className="btn ghost" onClick={() => setAsking(null)}>Cancel</button><button data-act="send" className="btn primary" onClick={sendRequest}>Send request</button></div>
        </Modal>
      )}
      {receiving && (
        <Modal title={`Receive ${receiving.t.number}`} onClose={() => { receiving.resolve(null); setReceiving(null); }}>
          <p className="muted">Enter what actually arrived. Any shortage is recorded.</p>
          <table className="lines">
            <thead><tr><th>Medicine</th><th className="num">Sent</th><th>Received</th></tr></thead>
            <tbody>{receiving.t.items.map((i: any, n: any) => (
              <tr key={n}><td>{i.name}</td><td className="num">{i.qty}</td>
                <td><input type="number" min="0" max={i.qty} value={receiving.qty[n]} onChange={(e) => setReceiving((r: any) => ({ ...r, qty: { ...r.qty, [n]: e.target.value } }))} /></td></tr>
            ))}</tbody>
          </table>
          <div className="form-actions">
            <button data-act="plain" className="btn ghost" onClick={() => { receiving.resolve(null); setReceiving(null); }}>Cancel</button>
            <button data-act="go" className="btn primary" onClick={() => { receiving.resolve(receiving.qty); setReceiving(null); }}><PackageCheck size={16} />Receive into stock</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
