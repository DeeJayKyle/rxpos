// Stock pages (matrix B1, B4, B5, B11, B12, B13): inventory, a medicine's stock card with its batches and every
// movement, adjusting a batch with a reason, adding stock from a delivery, counting, and what is expiring.
import { useMemo, useState } from 'react';
import { Plus, Trash2, SlidersHorizontal } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import { ADJUST_REASONS } from '../../data/ops.ts';
import { toMicro, toMinor, type Micro, type Minor } from '../../domain/money.ts';
import { Badge, Dialog, Empty, ExpiryBadge, Loading, Notice, PageHead, dateText, dateTimeText, qty as q, useAction, useCan, useMoney, useSession } from '../kit.tsx';

export function Inventory({ go }: { go: (p: string) => void }) {
  const fmt = useMoney();
  const can = useCan();
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | 'low' | 'out'>('all');
  const { data, error } = useQuery('inventory', find);
  const rows = (data ?? []).filter((p) => show === 'all' || (show === 'low' ? p.low : p.stock <= 0));
  const value = (data ?? []).reduce((a, p) => a + Math.max(0, p.stock) * p.cost, 0);
  return (
    <>
      <PageHead title="Inventory" lead="Stock on hand at this branch, from every sale, delivery, return and count." />
      <div className="filters">
        <label className="grow">Find <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, generic, category or barcode" autoFocus /></label>
        <div className="seg" role="group" aria-label="Show">
          {(['all', 'low', 'out'] as const).map((k) => <button key={k} className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{k === 'all' ? 'All' : k === 'low' ? 'Running low' : 'Out of stock'}</button>)}
        </div>
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data ? <Loading /> : (
        <>
          <p className="muted">{rows.length} medicines{can('costs.view', 'reports') ? ` · stock value at cost ${fmt(value, true)}` : ''}</p>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Medicine</th><th>Category</th><th className="num">In stock</th><th className="num">Reorder at</th><th>Next expiry</th><th className="num">Price</th></tr></thead>
              <tbody>{rows.map((p) => (
                <tr key={p.id} className="click" onClick={() => go(`/stock-card?id=${p.id}`)}>
                  <td><a href={`#/stock-card?id=${p.id}`}>{p.name}</a></td><td>{p.category}</td>
                  <td className="num">{p.stock <= 0 ? <Badge tone="danger">Out</Badge> : p.low ? <Badge tone="warn">{q(p.stock)} low</Badge> : q(p.stock)} <span className="muted">{p.unit}</span></td>
                  <td className="num">{p.reorder || '—'}</td>
                  <td>{p.nextExpiry ? <ExpiryBadge level={p.level} date={p.nextExpiry} /> : <span className="muted">—</span>}</td>
                  <td className="num">{fmt(p.price)}</td>
                </tr>
              ))}</tbody>
            </table>
            {!rows.length && <Empty>Nothing to show.</Empty>}
          </div>
        </>
      )}
    </>
  );
}

export function StockCard({ id, go }: { id?: string; go: (p: string) => void }) {
  const fmt = useMoney();
  const can = useCan();
  const { data: list } = useQuery('inventory', '');
  const { data } = useQuery('stockCard', id ?? '');
  const [adjust, setAdjust] = useState<{ batchId: string; batch: string; qty: number } | null>(null);
  return (
    <>
      <PageHead title="Stock Card" lead="Every movement of one medicine, with the balance after each.">
        <label className="field inline"><span className="sr">Medicine</span>
          <select value={id ?? ''} onChange={(e) => go(`/stock-card?id=${e.target.value}`)}>
            <option value="">Choose a medicine…</option>
            {list?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </PageHead>
      {!id ? <Empty>Choose a medicine to see its card.</Empty> : !data ? <Loading /> : (
        <>
          <h2 className="h2">{data.product.name} <span className="muted">· {fmt(data.product.price)} per {data.product.unit.toLowerCase() || 'unit'}</span></h2>
          <h3>Batches</h3>
          <div className="tbl-wrap">
            <table className="tbl compact">
              <thead><tr><th>Batch</th><th>Expiry</th><th className="num">In stock</th><th><span className="sr">Change</span></th></tr></thead>
              <tbody>{data.batches.map((b) => (
                <tr key={b.id}><td>{b.batch}</td><td><ExpiryBadge level={b.level} date={b.expiry} /></td><td className="num">{q(b.qty)}</td>
                  <td>{can('stock.adjust') && <button className="ghost sm" onClick={() => setAdjust({ batchId: b.id, batch: b.batch, qty: b.qty })}><SlidersHorizontal size={14} aria-hidden /> Adjust</button>}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <h3>Movements</h3>
          <div className="tbl-wrap">
            <table className="tbl compact">
              <thead><tr><th>When</th><th>What</th><th>Reference</th><th>Batch</th><th className="num">In / out</th><th className="num">Balance</th></tr></thead>
              <tbody>{data.moves.slice(0, 200).map((m) => (
                <tr key={m.id}><td>{dateTimeText(m.at)}</td><td>{m.type}</td><td>{m.ref}</td><td>{m.batch}</td>
                  <td className={'num ' + (m.qty < 0 ? 'neg' : 'pos')}>{m.qty > 0 ? '+' : '−'}{q(Math.abs(m.qty))}</td><td className="num">{q(m.balance)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
      {adjust && id && <AdjustDialog productId={id} {...adjust} onClose={() => setAdjust(null)} />}
    </>
  );
}

function AdjustDialog({ productId, batchId, batch, qty, onClose }: { productId: string; batchId: string; batch: string; qty: number; onClose: () => void }) {
  const [dir, setDir] = useState<'out' | 'in'>('out');
  const [n, setN] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  const save = async () => {
    const v = Number(n) || 0;
    const r = await run(() => call('adjust', { productId, batchId, qty: toMicro(dir === 'out' ? -v : v), reason, ...(note ? { note } : {}), ...(reason === 'Expired' && dir === 'out' ? { type: 'Expired write-off' as const } : {}) }), () => 'Stock changed and logged');
    if (r) onClose();
  };
  return (
    <Dialog title={`Adjust batch ${batch}`} onClose={onClose}>
      <p className="muted">{q(qty)} in this batch now.</p>
      <div className="seg" role="group" aria-label="Direction">
        <button className={dir === 'out' ? 'on' : ''} aria-pressed={dir === 'out'} onClick={() => setDir('out')}>Take out</button>
        <button className={dir === 'in' ? 'on' : ''} aria-pressed={dir === 'in'} onClick={() => setDir('in')}>Add</button>
      </div>
      <label className="field"><span>How many</span><input inputMode="decimal" value={n} onChange={(e) => setN(e.target.value)} data-autofocus="" /></label>
      <label className="field"><span>Reason</span><select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Choose…</option>{ADJUST_REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
      <label className="field"><span>Note (optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="row-end"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !n || !reason} onClick={() => void save()}>Save</button></div>
    </Dialog>
  );
}

interface RLine { productId: string; name: string; qty: string; cost: string; batch: string; expiry: string }
export function AddStock() {
  const s = useSession();
  const fmt = useMoney();
  const { data: products } = useQuery('inventory', '');
  const { data: suppliers } = useQuery('suppliers');
  const [supplierId, setSupplierId] = useState('');
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState(s.today);
  const [lines, setLines] = useState<RLine[]>([]);
  const [pick, setPick] = useState('');
  const [paid, setPaid] = useState('');
  const { run, busy } = useAction();
  const total = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0);
  const addLine = (id: string) => {
    const p = products?.find((x) => x.id === id);
    if (p) setLines([...lines, { productId: p.id, name: p.name, qty: '', cost: String(p.cost || ''), batch: '', expiry: '' }]);
    setPick('');
  };
  const set = (i: number, k: keyof RLine, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const save = async () => {
    const r = await run(() => call('receive', {
      supplierId, invoice, date, paid: toMinor(Number(paid) || 0, s.decimals) as Minor,
      lines: lines.map((l) => ({ productId: l.productId, name: l.name, qty: toMicro(Number(l.qty) || 0) as Micro, cost: toMinor(Number(l.cost) || 0, s.decimals), batch: l.batch, expiry: l.expiry })),
    }), (x) => `${String(x['number'])}: ${lines.length} lines received`);
    if (r) { setLines([]); setInvoice(''); setPaid(''); }
  };
  return (
    <>
      <PageHead title="Add Stock" lead="Record a delivery: every line needs its batch expiry date. It is saved in one go, with its stock and its goods received number." />
      <div className="panel form">
        <div className="grid3">
          <label className="field"><span>Supplier</span><select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Choose…</option>{suppliers?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="field"><span>Supplier’s invoice number</span><input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
          <label className="field"><span>Date received</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <div className="tbl-wrap">
          <table className="tbl compact">
            <thead><tr><th>Medicine</th><th>Quantity</th><th>Cost each</th><th>Batch number</th><th>Expiry</th><th className="num">Amount</th><th><span className="sr">Remove</span></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.name}</td>
                  <td><input className="qty" inputMode="decimal" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value)} aria-label={`Quantity of ${l.name}`} /></td>
                  <td><input className="qty" inputMode="decimal" value={l.cost} onChange={(e) => set(i, 'cost', e.target.value)} aria-label={`Cost of ${l.name}`} /></td>
                  <td><input className="qty" value={l.batch} onChange={(e) => set(i, 'batch', e.target.value)} aria-label={`Batch of ${l.name}`} /></td>
                  <td><input type="date" value={l.expiry} onChange={(e) => set(i, 'expiry', e.target.value)} aria-label={`Expiry of ${l.name}`} required /></td>
                  <td className="num">{fmt((Number(l.qty) || 0) * (Number(l.cost) || 0))}</td>
                  <td><button className="icon-btn sm" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove ${l.name}`}><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="field"><span><Plus size={14} aria-hidden /> Add a medicine</span>
          <select value={pick} onChange={(e) => addLine(e.target.value)}><option value="">Choose…</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <div className="row-between">
          <p className="total-line">Total <b>{fmt(total, true)}</b></p>
          <label className="field inline"><span>Paid now</span><input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0" /></label>
        </div>
        <div className="row-end"><button className="primary" disabled={busy || !lines.length || !supplierId} onClick={() => void save()}>Save delivery</button></div>
      </div>
    </>
  );
}

export function Expiry() {
  const fmt = useMoney();
  const [days, setDays] = useState(180);
  const { data } = useQuery('expiry', days);
  const value = (data ?? []).reduce((a, x) => a + x.value, 0);
  return (
    <>
      <PageHead title="Expiring / Expired" lead="Batches with stock that expire soon or have expired. Expired stock is never sold unless a pharmacist gives a reason." />
      <div className="filters"><label>Within <select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label></div>
      {!data ? <Loading /> : (
        <>
          <p className="muted">{data.length} batches · {fmt(value, true)} at cost</p>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="num">Days</th><th className="num">In stock</th><th className="num">Value at cost</th></tr></thead>
            <tbody>{data.map((b) => (
              <tr key={b.batchId}><td><a href={`#/stock-card?id=${b.productId}`}>{b.name}</a></td><td>{b.batch}</td><td><ExpiryBadge level={b.level} date={b.expiry} /></td>
                <td className="num">{b.days < 0 ? <Badge tone="danger">{-b.days} days ago</Badge> : b.days}</td><td className="num">{q(b.qty)}</td><td className="num">{fmt(b.value)}</td></tr>
            ))}</tbody>
          </table>{!data.length && <Empty>Nothing expires in this time.</Empty>}</div>
        </>
      )}
    </>
  );
}

export function StockCount() {
  const { data } = useQuery('inventory', '');
  const [find, setFind] = useState('');
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [cardFor, setCardFor] = useState<string | null>(null);
  const { run, busy } = useAction();
  const rows = useMemo(() => (data ?? []).filter((p) => p.name.toLowerCase().includes(find.toLowerCase())), [data, find]);
  const filled = Object.entries(counted).filter(([, v]) => v !== '');
  const post = async () => {
    // a count per medicine is posted against its batches: a shortfall comes off the batches that expire first, a
    // surplus goes to the first batch; every batch touched gets its own counted figure
    const counts = [] as { productId: string; batchId: string | null; counted: Micro; expected: Micro }[];
    for (const [pid, v] of filled) {
      const card = await call('stockCard', pid);
      if (!card || !card.batches.length) continue;
      const total = card.batches.reduce((a, b) => a + b.qty, 0);
      let diff = (Number(v) || 0) - total;
      if (diff > 0) { const b = card.batches.find((x) => x.qty >= 0) ?? card.batches[0]!; counts.push({ productId: pid, batchId: b.id, expected: toMicro(b.qty), counted: toMicro(b.qty + diff) }); continue; }
      for (const b of card.batches) {
        if (diff >= 0) break;
        if (b.qty <= 0) continue;
        const take = Math.min(b.qty, -diff);
        counts.push({ productId: pid, batchId: b.id, expected: toMicro(b.qty), counted: toMicro(b.qty - take) });
        diff += take;
      }
    }
    const r = await run(() => call('count', counts, 'Shelf count'), (x) => `${String(x['number'])}: ${String(x['changed'])} medicines changed`);
    if (r) setCounted({});
  };
  return (
    <>
      <PageHead title="Stock Count" lead="Type what is on the shelf. Only the medicines you count are changed; the difference is logged as a stock count.">
        <button className="primary" disabled={busy || !filled.length} onClick={() => void post()}>Post count ({filled.length})</button>
      </PageHead>
      <div className="filters"><label className="grow">Find <input value={find} onChange={(e) => setFind(e.target.value)} /></label></div>
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl compact">
          <thead><tr><th>Medicine</th><th className="num">The system says</th><th>Counted</th><th className="num">Difference</th></tr></thead>
          <tbody>{rows.map((p) => {
            const v = counted[p.id];
            const diff = v === undefined || v === '' ? null : (Number(v) || 0) - p.stock;
            return (
              <tr key={p.id}><td><button className="link" onClick={() => setCardFor(p.id)}>{p.name}</button></td><td className="num">{q(p.stock)}</td>
                <td><input className="qty" inputMode="decimal" value={v ?? ''} onChange={(e) => setCounted({ ...counted, [p.id]: e.target.value })} aria-label={`Counted ${p.name}`} /></td>
                <td className={'num ' + (diff ? (diff < 0 ? 'neg' : 'pos') : '')}>{diff === null ? '' : diff === 0 ? 'Matches' : (diff > 0 ? '+' : '−') + q(Math.abs(diff))}</td></tr>
            );
          })}</tbody>
        </table></div>
      )}
      {cardFor && <Dialog title="Batches" onClose={() => setCardFor(null)}><BatchList id={cardFor} /></Dialog>}
    </>
  );
}
function BatchList({ id }: { id: string }) {
  const { data } = useQuery('stockCard', id);
  if (!data) return <Loading />;
  return <ul className="plain">{data.batches.map((b) => <li key={b.id}>{b.batch} · {dateText(b.expiry)} · {q(b.qty)}</li>)}</ul>;
}
