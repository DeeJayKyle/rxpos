import { useMemo, useState } from 'react';
import { Building2, Truck, PackageCheck, Send, MapPin } from 'lucide-react';
import { DataTable } from '../datatable.tsx';
import { useStore, today, dayOf, uid, now, put, move, audit, allocate, batchValue, MAIN_BRANCH } from '../store.tsx';
import { Modal, Tabs, Empty, SearchBox, Stat } from '../ui.tsx';
import { toast, ask } from '../feedback.tsx';
import { dateLocale } from '../showdate.ts';

/** Every branch side by side. Branches themselves are added and removed by the RxPOS owner (owner console). */
export default function Branches() {
  const { db, stockIndex, fmt, branchId, setBranchId, batchesOf } = useStore();
  const month = today().slice(0, 7);

  const stats = useMemo(() => {
    const reorder = new Map<any, any>(db.products.map((p: any) => [p.id, p.reorder || 0]));
    return db.branches.map((b: any) => {
      let stockValue = 0, expired = 0, low = 0;
      for (const p of db.products) {
        const q = stockIndex.product.get(b.id + '|' + p.id) || 0;
        if (q > 0) { const v = batchValue(p, batchesOf, b.id); stockValue += v.value; expired += v.expired; }
        if (q <= reorder.get(p.id)) low++;
      }
      const sales = db.sales.filter((s: any) => s.status !== 'refunded' && (s.branchId || MAIN_BRANCH) === b.id);
      const todays = sales.filter((s: any) => dayOf(s.date) === today());
      const monthly = sales.filter((s: any) => dayOf(s.date).slice(0, 7) === month);
      return { ...b, stockValue, expired, low, today: todays.reduce((a: any, s: any) => a + s.total, 0), todayN: todays.length, month: monthly.reduce((a: any, s: any) => a + s.total, 0) };
    });
  }, [db.branches, db.products, db.sales, stockIndex, batchesOf, month]);

  const totals = stats.reduce((a: any, b: any) => ({ today: a.today + b.today, month: a.month + b.month, stock: a.stock + b.stockValue, expired: a.expired + b.expired }), { today: 0, month: 0, stock: 0, expired: 0 });

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Branches</h1><div className="sub">All branches at a glance · this device works as <strong>{db.branches.find((b: any) => b.id === branchId)?.name}</strong></div></div>
      </div>
      <div className="stats">
        <Stat label="Sales today – all branches" value={fmt(totals.today)} icon={Building2} tone="teal" />
        <Stat label="Sales this month" value={fmt(totals.month)} tone="violet" />
        <Stat label="Stock value – all branches" value={fmt(totals.stock)} sub={`at cost · expired ${fmt(totals.expired)} not included`} />
      </div>
      <div className="branch-grid">
        {stats.map((b: any) => (
          <div key={b.id} className={'card branch-card' + (b.id === branchId ? ' current' : '')}>
            <h3><Building2 size={18} />{b.name}</h3>
            {b.address && <p className="muted small"><MapPin size={12} /> {b.address}</p>}
            <div className="kv"><span>Today</span><strong>{fmt(b.today)}</strong><small className="muted">{b.todayN} sales</small></div>
            <div className="kv"><span>This month</span><strong>{fmt(b.month)}</strong></div>
            <div className="kv"><span>Stock value</span><strong>{fmt(b.stockValue)}</strong>{b.expired > 0 && <small className="muted">+ {fmt(b.expired)} expired</small>}</div>
            <div className="kv"><span>Low / out of stock</span><strong className={b.low ? 'text-warn' : ''}>{b.low}</strong></div>
            {b.id === branchId ? <span className="badge ok">This device</span>
              : <button className="btn sm ghost" onClick={async () => (await ask({ title: `Switch this device to ${b.name}?`, message: 'Sales, stock and receipts on this device will be recorded for that branch.', confirmText: 'Switch' })) && (setBranchId(b.id), toast(`This device now works as ${b.name}`))}>Use on this device</button>}
          </div>
        ))}
      </div>
      <p className="muted small">To add, rename or remove a branch, contact your RxPOS provider.</p>
    </div>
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
  const incoming = db.transfers.filter((t: any) => t.toId === branchId);
  const outgoing = db.transfers.filter((t: any) => t.fromId === branchId);
  const list = tab === 'incoming' ? incoming : outgoing;

  const send = async () => {
    const lines = creating.lines.filter((l: any) => Number(l.qty) > 0);
    if (!creating.toId) return toast('Choose the branch to send to', 'warn');
    if (!lines.length) return toast('Add at least one medicine', 'warn');
    for (const l of lines) {
      const have = products.find((p: any) => p.id === l.productId)?.stock || 0;
      if (Number(l.qty) > have) return toast(`Only ${have} ${l.name} in stock`, 'error');
    }
    const t: any = { id: uid(), number: '', date: now(), fromId: branchId, toId: creating.toId, status: 'In transit', sentBy: user.name, note: creating.note, items: [] };
    update((d: any) => {
      t.number = numberFor(d, 'TR'); // step 7: counted with the transfer
      for (const l of lines) {
        const alloc = allocate(batchesOf(l.productId), Number(l.qty), { allowExpired: false });
        t.items.push({ productId: l.productId, name: l.name, qty: Number(l.qty), alloc });
        for (const a of alloc) move(d, { productId: l.productId, qty: -a.qty, type: 'Transfer out', ref: `${t.number} → ${name(t.toId)}`, user: user.name, batchId: a.batchId, branchId });
      }
      put(d, 'transfers', t);
      audit(d, user, 'Stock transfer sent', `${t.number} to ${name(t.toId)}: ${lines.length} lines`, branchId);
    });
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

  const matches = q ? products.filter((p: any) => p.stock > 0 && `${p.name} ${p.barcode}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Stock Transfers</h1><div className="sub">{incoming.filter((t: any) => t.status === 'In transit').length} incoming waiting to be received</div></div>
        <button className="btn primary" disabled={!others.length} onClick={() => setCreating({ toId: others[0]?.id || '', note: '', lines: [] })}><Send size={16} />New transfer</button>
      </div>
      {!others.length && <div className="notice">Transfers need a second branch. Ask your RxPOS provider to add one.</div>}
      <Tabs tabs={[['incoming', 'Incoming'], ['outgoing', 'Sent']]} value={tab} onChange={setTab} />
      <DataTable id={'transfers-' + tab} rows={list} sort={['date', -1]} resetKey={tab} empty={tab === 'incoming' ? 'Nothing on its way to this branch. Stock another branch sends here shows up to receive.' : 'Nothing sent yet. Press New transfer to send stock to another branch.'} columns={[
        { id: 'number', label: 'Transfer', key: 'number', render: (t: any) => <><strong>{t.number}</strong><br /><small className="muted">by {t.sentBy}</small></> },
        { id: 'date', label: 'Date', key: 'date', render: (t: any) => new Date(t.date).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) },
        { id: 'branch', label: tab === 'incoming' ? 'From' : 'To', sortBy: (t: any) => name(tab === 'incoming' ? t.fromId : t.toId), render: (t: any) => name(tab === 'incoming' ? t.fromId : t.toId) },
        { id: 'items', label: 'Items', sortBy: (t: any) => t.items.length, csv: (t: any) => t.items.map((i: any) => `${i.name} ×${i.qty}`).join(', '), render: (t: any) => t.items.map((i: any) => `${i.name} ×${i.qty}`).join(', ') },
        { id: 'status', label: 'Status', key: 'status', render: (t: any) => <span className={'badge ' + (t.status === 'In transit' ? 'warn' : t.status === 'Received' ? 'ok' : 'danger')}>{t.status}</span> },
        { id: 'actions', label: 'Actions', noExport: true, className: 'actions', render: (t: any) => tab === 'incoming' && t.status === 'In transit' && <button className="btn sm primary" onClick={() => receive(t)}><PackageCheck size={14} />Receive</button> },
      ]} />

      {creating && (
        <Modal title={<><Truck size={18} /> New stock transfer</>} onClose={() => setCreating(null)} wide>
          <div className="form-grid">
            <label className="field"><span>From</span><input value={name(branchId)} disabled /></label>
            <label className="field"><span>To branch</span>
              <select value={creating.toId} onChange={(e) => setCreating({ ...creating, toId: e.target.value })}>{others.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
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
            <thead><tr><th>Medicine</th><th>Available</th><th>Send</th><th /></tr></thead>
            <tbody>
              {creating.lines.map((l: any, i: any) => (
                <tr key={l.productId}><td>{l.name}</td><td>{products.find((p: any) => p.id === l.productId)?.stock}</td>
                  <td><input type="number" min="1" value={l.qty} onChange={(e) => setCreating((c: any) => ({ ...c, lines: c.lines.map((x: any, j: any) => (j === i ? { ...x, qty: e.target.value } : x)) }))} /></td>
                  <td><button className="icon-btn" aria-label="Remove this line" title="Remove this line" onClick={() => setCreating((c: any) => ({ ...c, lines: c.lines.filter((_: any, j: any) => j !== i) }))}>×</button></td></tr>
              ))}
              {!creating.lines.length && <Empty colSpan={4}>Search above to add the medicines to send</Empty>}
            </tbody>
          </table>
          <div className="form-actions"><button className="btn ghost" onClick={() => setCreating(null)}>Cancel</button><button className="btn primary" onClick={send}><Send size={16} />Send stock</button></div>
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
            <button className="btn ghost" onClick={() => { receiving.resolve(null); setReceiving(null); }}>Cancel</button>
            <button className="btn primary" onClick={() => { receiving.resolve(receiving.qty); setReceiving(null); }}><PackageCheck size={16} />Receive into stock</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
