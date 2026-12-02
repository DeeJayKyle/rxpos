// Debtors and creditors (matrix D3), medicine list with add/edit (B1), quick price edit (B3), reorder and dead stock
// (B9), and the pharmacy's settings (E8).
import { categoryOf, categoryOptions } from '../../rules/tax.js';
import { useMemo, useState } from 'react';
import { Plus, Pencil, Save } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import { toMinor, type Minor } from '../../domain/money.ts';
import { Badge, Dialog, Empty, Loading, Notice, PageHead, dateText, qty as q, useAction, useCan, useMoney, useSession } from '../kit.tsx';

export function Balances({ kind }: { kind: 'customer' | 'supplier' }) {
  const fmt = useMoney();
  const { data: c } = useQuery('customers');
  const { data: s } = useQuery('suppliers');
  const [paying, setPaying] = useState<{ id: string; name: string; owed: number } | null>(null);
  const rows = (kind === 'customer' ? c : s)?.filter((x) => x.owed > 0).sort((a, b) => b.owed - a.owed);
  const total = rows?.reduce((a, x) => a + x.owed, 0) ?? 0;
  return (
    <>
      <PageHead title={kind === 'customer' ? 'Debtors' : 'Creditors'} lead={kind === 'customer' ? 'Clients who owe the pharmacy, from credit sales less what they have paid.' : 'Suppliers the pharmacy owes, from deliveries less what was paid.'} />
      {!rows ? <Loading /> : (
        <>
          <p className="muted">{rows.length} {kind === 'customer' ? 'clients' : 'suppliers'} · {fmt(total, true)} in all</p>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Name</th><th>Phone</th><th className="num">{kind === 'customer' ? 'Owes' : 'We owe'}</th><th><span className="sr">Pay</span></th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.id}><td>{x.name}</td><td>{x.phone}</td><td className="num">{fmt(x.owed)}</td>
                <td><button className="ghost sm" onClick={() => setPaying({ id: x.id, name: x.name, owed: x.owed })}>{kind === 'customer' ? 'Receive payment' : 'Pay'}</button></td></tr>
            ))}</tbody>
          </table>{!rows.length && <Empty>Nothing is owed.</Empty>}</div>
        </>
      )}
      {paying && <PaymentDialog kind={kind} {...paying} onClose={() => setPaying(null)} />}
    </>
  );
}

function PaymentDialog({ kind, id, name, owed, onClose }: { kind: 'customer' | 'supplier'; id: string; name: string; owed: number; onClose: () => void }) {
  const s = useSession();
  const fmt = useMoney();
  const [amount, setAmount] = useState(String(owed));
  const [method, setMethod] = useState<'Cash' | 'Mobile Money' | 'Bank' | 'Card'>('Cash');
  const [note, setNote] = useState('');
  const { run, busy } = useAction();
  const save = async () => {
    const r = await run(() => call('recordPayment', { kind, partyId: id, amount: toMinor(Number(amount) || 0, s.decimals), method, date: `${s.today}T12:00:00.000Z`, note }), () => 'Payment recorded');
    if (r) onClose();
  };
  return (
    <Dialog title={kind === 'customer' ? `Payment from ${name}` : `Pay ${name}`} onClose={onClose}>
      <p className="muted">Outstanding: <b>{fmt(owed, true)}</b></p>
      <label className="field"><span>Amount</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-autofocus="" /></label>
      <label className="field"><span>Method</span><select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option>Cash</option><option>Mobile Money</option><option>Bank</option><option>Card</option></select></label>
      <label className="field"><span>Note</span><input value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="row-end"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !(Number(amount) > 0)} onClick={() => void save()}>Record payment</button></div>
    </Dialog>
  );
}

export function Medicines() {
  const fmt = useMoney();
  const can = useCan();
  const [find, setFind] = useState('');
  const { data } = useQuery('inventory', find);
  const [edit, setEdit] = useState<string | 'new' | null>(null);
  return (
    <>
      <PageHead title="Medicine List" lead="Every medicine the pharmacy sells, with its prices.">
        {can('medicines.manage') && <button className="primary" onClick={() => setEdit('new')}><Plus size={16} aria-hidden /> Add a medicine</button>}
      </PageHead>
      <div className="filters"><label className="grow">Find <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name, generic, category or barcode" /></label></div>
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>Medicine</th><th>Generic</th><th>Category</th><th>Unit</th><th className="num">Price</th><th className="num">Cost</th><th className="num">Margin</th><th><span className="sr">Edit</span></th></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id}><td>{p.name}</td><td>{p.generic}</td><td>{p.category}</td><td>{p.unit}</td><td className="num">{fmt(p.price)}</td><td className="num">{fmt(p.cost)}</td>
              <td className="num">{p.price > 0 ? `${Math.round(((p.price - p.cost) / p.price) * 100)}%` : ''}</td>
              <td>{can('medicines.manage') && <button className="icon-btn sm" onClick={() => setEdit(p.id)} aria-label={`Edit ${p.name}`}><Pencil size={14} /></button>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <MedicineDialog id={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function MedicineDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useSession();
  const can = useCan();
  const { data: list } = useQuery('inventory', '');
  const p = id ? list?.find((x) => x.id === id) : undefined;
  const [f, setF] = useState<Record<string, string> | null>(null);
  const v = f ?? (id && !p ? null : { name: p?.name ?? '', generic: p?.generic ?? '', category: p?.category ?? '', unit: p?.unit || 'Tablet', barcode: p?.barcode ?? '', price: String(p?.price ?? ''), cost: String(p?.cost ?? ''), reorder: String(p?.reorder ?? ''), taxCategory: p?.taxCategory ?? '', rx: p?.rx ? '1' : '', controlled: p?.controlled ? '1' : '' });
  const { run, busy } = useAction();
  if (!v) return <Dialog title="Medicine" onClose={onClose}><Loading /></Dialog>;
  const set = (k: string, x: string) => setF({ ...v, [k]: x });
  const m = (x: string) => toMinor(Number(x) || 0, s.decimals) as Minor;
  const save = async () => {
    const r = await run(() => call('saveProduct', { ...(id ? { id } : {}), name: v['name']!, generic: v['generic']!, category: v['category']!, unit: v['unit']!, barcode: v['barcode']!, price: m(v['price']!), ...(can('costs.edit') || !id ? { cost: m(v['cost']!) } : {}), reorderLevel: Number(v['reorder']) || 0,
      ...(v['taxCategory'] ? { taxCategory: v['taxCategory'] } : {}), rx: !!v['rx'], controlled: !!v['controlled'] }), (x) => `${String(x['name'])} saved`);
    if (r) onClose();
  };
  const field = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <label className="field"><span>{label}</span><input value={v[k]} onChange={(e) => set(k, e.target.value)} {...extra} /></label>
  );
  return (
    <Dialog title={id ? `Edit ${p?.name ?? ''}` : 'Add a medicine'} onClose={onClose}>
      {field('name', 'Name, strength and form', { 'data-autofocus': '' })}
      <div className="grid2">{field('generic', 'Generic name')}{field('category', 'Category')}</div>
      <div className="grid2">{field('unit', 'Unit sold')}{field('barcode', 'Barcode')}</div>
      <div className="grid2">{field('price', 'Selling price', { inputMode: 'decimal', disabled: !!id && !can('prices.edit') })}{field('cost', 'Cost price', { inputMode: 'decimal', disabled: !!id && !can('costs.edit') })}</div>
      <div className="grid2">{field('reorder', 'Reorder when stock falls to', { inputMode: 'decimal' })}
        <label className="field"><span>VAT category</span><select value={v['taxCategory']} onChange={(e) => set('taxCategory', e.target.value)}>
          <option value="">The pharmacy's default</option>{(categoryOptions(18) as { value: string; label: string }[]).map((o) => <option key={o.value} value={o.value}>{o.value === 'standard' ? 'Standard rate' : o.label}</option>)}</select></label></div>
      <label className="check-row"><input type="checkbox" checked={!!v['rx']} onChange={(e) => set('rx', e.target.checked ? '1' : '')} /> Prescription only (Rx): the till asks for the prescription to be checked</label>
      <label className="check-row"><input type="checkbox" checked={!!v['controlled']} onChange={(e) => set('controlled', e.target.checked ? '1' : '')} /> Controlled drug: the till asks for the register details</label>
      <div className="row-end"><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !v['name']!.trim()} onClick={() => void save()}>Save</button></div>
    </Dialog>
  );
}

export function QuickEdit() {
  const s = useSession();
  const fmt = useMoney();
  const can = useCan();
  const { data } = useQuery('inventory', '');
  const [find, setFind] = useState('');
  const [changes, setChanges] = useState<Record<string, { price?: string; cost?: string }>>({});
  const { run, busy } = useAction();
  const rows = useMemo(() => (data ?? []).filter((p) => p.name.toLowerCase().includes(find.toLowerCase())), [data, find]);
  const changed = Object.entries(changes).filter(([id, c]) => { const p = data?.find((x) => x.id === id); return p && ((c.price !== undefined && Number(c.price) !== p.price) || (c.cost !== undefined && Number(c.cost) !== p.cost)); });
  const save = async () => {
    for (const [id, c] of changed) {
      const p = data!.find((x) => x.id === id)!;
      const ok = await run(() => call('saveProduct', { id, name: p.name, generic: p.generic, category: p.category, unit: p.unit, barcode: p.barcode, reorderLevel: p.reorder,
        price: toMinor(Number(c.price ?? p.price) || 0, s.decimals), ...(c.cost !== undefined ? { cost: toMinor(Number(c.cost) || 0, s.decimals) } : {}) }));
      if (!ok) return;
    }
    setChanges({});
  };
  return (
    <>
      <PageHead title="Quick Edit" lead="Change many prices at once. Each change is checked against your permissions and logged.">
        <button className="primary" disabled={busy || !changed.length} onClick={() => void save()}><Save size={16} aria-hidden /> Save {changed.length} changes</button>
      </PageHead>
      <div className="filters"><label className="grow">Find <input value={find} onChange={(e) => setFind(e.target.value)} /></label></div>
      {!data ? <Loading /> : (
        <div className="tbl-wrap"><table className="tbl compact">
          <thead><tr><th>Medicine</th><th>Selling price</th><th>Cost price</th><th className="num">Margin</th></tr></thead>
          <tbody>{rows.map((p) => {
            const c = changes[p.id] ?? {};
            const price = Number(c.price ?? p.price) || 0, cost = Number(c.cost ?? p.cost) || 0;
            return (
              <tr key={p.id}><td>{p.name}</td>
                <td><input className="qty" inputMode="decimal" value={c.price ?? String(p.price)} disabled={!can('prices.edit')} onChange={(e) => setChanges({ ...changes, [p.id]: { ...c, price: e.target.value } })} aria-label={`Price of ${p.name}`} /></td>
                <td><input className="qty" inputMode="decimal" value={c.cost ?? String(p.cost)} disabled={!can('costs.edit')} onChange={(e) => setChanges({ ...changes, [p.id]: { ...c, cost: e.target.value } })} aria-label={`Cost of ${p.name}`} /></td>
                <td className="num">{price > 0 ? (cost >= price ? <Badge tone="danger">At a loss</Badge> : `${Math.round(((price - cost) / price) * 100)}%`) : ''} <span className="sr">{fmt(price)}</span></td></tr>
            );
          })}</tbody>
        </table></div>
      )}
    </>
  );
}

export function Reorder() {
  const fmt = useMoney();
  const [view, setView] = useState<'order' | 'dead'>('order');
  const { data } = useQuery('reorder', 30);
  const rows = (data ?? []).filter((r) => (view === 'order' ? r.suggest > 0 && (r.stock <= r.reorder || (r.daysLeft !== null && r.daysLeft < 14)) : r.stock > 0 && r.perDay === 0))
    .sort((a, b) => (view === 'order' ? (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) : b.stock * b.cost - a.stock * a.cost));
  return (
    <>
      <PageHead title="Reorder & Dead Stock" lead="What to order, from the last 30 days of sales, to cover the next 30 days; and stock that has not sold." />
      <div className="seg" role="group" aria-label="Show">
        <button className={view === 'order' ? 'on' : ''} aria-pressed={view === 'order'} onClick={() => setView('order')}>To order</button>
        <button className={view === 'dead' ? 'on' : ''} aria-pressed={view === 'dead'} onClick={() => setView('dead')}>Not selling</button>
      </div>
      {!data ? <Loading /> : (
        <div className="tbl-wrap" style={{ marginTop: 12 }}><table className="tbl">
          <thead><tr><th>Medicine</th><th className="num">In stock</th><th className="num">Sold a day</th>{view === 'order' ? <><th className="num">Days left</th><th className="num">Order</th><th className="num">About</th></> : <><th>Last sold</th><th className="num">Value at cost</th></>}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td className="num">{q(r.stock)}</td><td className="num">{r.perDay}</td>
              {view === 'order'
                ? <><td className="num">{r.daysLeft === null ? '—' : r.daysLeft <= 3 ? <Badge tone="danger">{r.daysLeft}</Badge> : r.daysLeft}</td><td className="num"><b>{q(r.suggest)}</b></td><td className="num">{fmt(r.suggest * r.cost)}</td></>
                : <><td>{r.lastSale ? dateText(r.lastSale) : 'Never'}</td><td className="num">{fmt(r.stock * r.cost)}</td></>}
            </tr>
          ))}</tbody>
        </table>{!rows.length && <Empty>Nothing here.</Empty>}</div>
      )}
    </>
  );
}

export function Settings() {
  const { data } = useQuery('settings');
  const [f, setF] = useState<Record<string, string | boolean> | null>(null);
  const { run, busy } = useAction();
  if (!data) return <Loading />;
  const v = f ?? { name: String(data['name'] ?? ''), address: String(data['address'] ?? ''), phone: String(data['phone'] ?? ''), license: String(data['license'] ?? ''), tin: String(data['tin'] ?? ''), receiptFooter: String(data['receiptFooter'] ?? ''), taxRate: String(data['taxRate'] ?? 0), defaultTaxCategory: categoryOf(null, data) as string, expiryWarnDays: String(data['expiryWarnDays'] ?? 90) };
  const set = (k: string, x: string | boolean) => setF({ ...v, [k]: x });
  const txt = (k: string, label: string) => <label className="field"><span>{label}</span><input value={String(v[k])} onChange={(e) => set(k, e.target.value)} /></label>;
  const save = () => run(() => call('saveSettings', { ...v, taxRate: Number(v['taxRate']) || 0, expiryWarnDays: Number(v['expiryWarnDays']) || 90 }), () => 'Settings saved').then(() => setF(null));
  return (
    <>
      <PageHead title="Settings" lead="The pharmacy’s details, printed on every receipt, and VAT." />
      <div className="panel form narrow">
        {txt('name', 'Pharmacy name')}{txt('address', 'Address')}
        <div className="grid2">{txt('phone', 'Phone')}{txt('tin', 'TIN')}</div>
        {txt('license', 'Licence number')}{txt('receiptFooter', 'Receipt footer')}
        <div className="grid2">{txt('taxRate', 'VAT %')}{txt('expiryWarnDays', 'Warn of expiry (days)')}</div>
        <label className="field"><span>VAT category of medicines not yet classified</span>
          <select value={String(v['defaultTaxCategory'])} onChange={(e) => set('defaultTaxCategory', e.target.value)}>
            {(categoryOptions(v['taxRate']) as { value: string; label: string }[]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></label>
        {Number(v['taxRate']) > 0 && <Notice tone="info">VAT is added to the price of each medicine by its VAT category, as in today's app. Sales already made keep the VAT they had.</Notice>}
        <div className="row-end"><button className="primary" disabled={busy || !f} onClick={() => void save()}>Save settings</button></div>
      </div>
    </>
  );
}
