// Point of sale, retail and wholesale (matrix A1, A2, A5, A6, A16). Keyboard first: type or scan, Enter adds the first
// match, F9 completes. The sale is recorded in one transaction by the data worker (sale.ts): stock first expiry first
// out, receipt number from this till, nothing half saved. The sale's id is made when the basket opens, so a double
// press records it once.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Trash2, Printer, ShoppingCart, Search, UserRound } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import type { PaymentMethod } from '../../data/sale.ts';
import { toMicro, toMinor, type Minor } from '../../domain/money.ts';
import { Badge, Dialog, ExpiryBadge, Notice, PageHead, dateTimeText, qty as q, useAction, useCan, useMoney, useSession } from '../kit.tsx';

interface Line { productId: string; name: string; price: number; cost: number; qty: number; stock: number; unit: string }
const METHODS: PaymentMethod[] = ['Cash', 'Mobile Money', 'Card', 'Bank', 'Credit'];

export function POS({ wholesale = false }: { wholesale?: boolean }) {
  const s = useSession();
  const can = useCan();
  const fmt = useMoney();
  const { run, busy } = useAction();
  const [find, setFind] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const [tendered, setTendered] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const { data: stock } = useQuery('inventory', '');
  const { data: customers } = useQuery('customers');

  const matches = useMemo(() => {
    const n = find.trim().toLowerCase();
    if (!n || !stock) return [];
    const exact = stock.find((p) => p.barcode && p.barcode === find.trim());
    if (exact) return [exact];
    return stock.filter((p) => p.name.toLowerCase().includes(n) || p.generic.toLowerCase().includes(n) || p.category.toLowerCase().includes(n)).slice(0, 8);
  }, [find, stock]);

  const d = s.decimals;
  const mm = (v: number) => toMinor(v, d);
  const subtotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
  const disc = Math.min(Number(discount) || 0, subtotal);
  const total = subtotal - disc;
  const cash = Number(tendered) || 0;
  const change = method === 'Cash' && cash > total ? cash - total : 0;

  const add = (p: NonNullable<typeof stock>[number]) => {
    setLines((ls) => {
      const at = ls.findIndex((l) => l.productId === p.id);
      if (at >= 0) return ls.map((l, k) => (k === at ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { productId: p.id, name: p.name, price: wholesale ? p.wholesale : p.price, cost: p.cost, qty: 1, stock: p.stock, unit: p.unit }];
    });
    setFind('');
    searchRef.current?.focus();
  };
  const setQty = (i: number, v: number) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, qty: Math.max(0, v) } : l)));
  const remove = (i: number) => setLines((ls) => ls.filter((_, k) => k !== i));

  const complete = async () => {
    setProblem('');
    if (!lines.length) return setProblem('The basket is empty.');
    if (lines.some((l) => !(l.qty > 0))) return setProblem('Every line needs a quantity more than 0.');
    const short = lines.find((l) => l.qty > l.stock);
    if (short) return setProblem(`${short.name}: only ${q(Math.max(0, short.stock))} in stock.`);
    if (method === 'Cash' && tendered && cash < total) return setProblem(`The cash given (${fmt(cash)}) is less than the total (${fmt(total)}).`);
    if (method === 'Credit' && !customerId) return setProblem('A credit sale needs the client: choose who is buying.');
    const cust = customers?.find((c) => c.id === customerId);
    const paid = method === 'Credit' ? Math.min(total, Number(paidNow) || 0) : total;
    const r = await run(() => call('sell', {
      id: saleId, type: wholesale ? 'wholesale' : 'retail', payment: method, paid: mm(paid), tendered: mm(method === 'Cash' && cash ? cash : paid),
      lines: lines.map((l) => ({ productId: l.productId, name: l.name, price: mm(l.price), qty: toMicro(l.qty), cost: mm(l.cost) })),
      ...(disc ? { discount: mm(disc) as Minor } : {}),
      ...(cust ? { customerId: cust.id, customerName: cust.name } : {}),
    }), (x) => `${String(x.sale['number'])} recorded${x.duplicate ? ' (already saved)' : ''}`);
    if (!r) return;
    setReceiptId(r.sale.id);
    setLines([]); setDiscount(''); setTendered(''); setPaidNow(''); setCustomerId(''); setMethod('Cash');
    setSaleId(crypto.randomUUID());
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'F9' || (e.key === 'Enter' && e.ctrlKey)) { e.preventDefault(); void complete(); } };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  });

  if (!can(wholesale ? 'pos.wholesale' : 'pos.sell')) return <Notice tone="warn">Your role cannot sell here.</Notice>;
  return (
    <>
      <PageHead title={wholesale ? 'POS – Wholesale' : 'POS – Retail'} lead="Type a name or scan a barcode. Enter adds the first match, F9 completes the sale." />
      <div className="pos">
        <section className="panel">
          <label className="search"><Search size={18} aria-hidden /><span className="sr">Find a medicine</span>
            <input ref={searchRef} autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a medicine…" autoComplete="off"
              onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { e.preventDefault(); add(matches[0]); } }} />
          </label>
          {find && (
            <ul className="results" aria-label="Matching medicines">
              {matches.map((p) => (
                <li key={p.id}>
                  <button onClick={() => add(p)} disabled={p.stock <= 0}>
                    <span className="nm">{p.name}<small>{p.category} · {p.unit}</small></span>
                    <span className="st">{p.stock > 0 ? <Badge tone={p.low ? 'warn' : 'ok'}>{q(p.stock)} in stock</Badge> : <Badge tone="danger">Out of stock</Badge>}
                      {p.nextExpiry && <ExpiryBadge level={p.level} date={p.nextExpiry} />}</span>
                    <b>{fmt(wholesale ? p.wholesale : p.price)}</b>
                  </button>
                </li>
              ))}
              {!matches.length && <li className="muted pad">No medicine matches “{find}”.</li>}
            </ul>
          )}
          <table className="tbl cart">
            <caption className="sr">Basket</caption>
            <thead><tr><th>Medicine</th><th className="num">Price</th><th>Quantity</th><th className="num">Amount</th><th><span className="sr">Remove</span></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.productId}>
                  <td>{l.name}{l.qty > l.stock && <div><Badge tone="danger">Only {q(Math.max(0, l.stock))} in stock</Badge></div>}</td>
                  <td className="num">{fmt(l.price)}</td>
                  <td>
                    <div className="stepper">
                      <button className="icon-btn sm" onClick={() => setQty(i, l.qty - 1)} aria-label={`One less ${l.name}`}><Minus size={14} /></button>
                      <input inputMode="decimal" value={l.qty} onChange={(e) => setQty(i, Number(e.target.value) || 0)} aria-label={`Quantity of ${l.name}`} />
                      <button className="icon-btn sm" onClick={() => setQty(i, l.qty + 1)} aria-label={`One more ${l.name}`}><Plus size={14} /></button>
                    </div>
                  </td>
                  <td className="num">{fmt(l.price * l.qty)}</td>
                  <td><button className="icon-btn sm" onClick={() => remove(i)} aria-label={`Remove ${l.name}`}><Trash2 size={14} /></button></td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={5} className="muted pad"><ShoppingCart size={16} aria-hidden /> The basket is empty. Find a medicine above.</td></tr>}
            </tbody>
          </table>
        </section>
        <aside className="panel pay" aria-label="Payment">
          <label className="field"><span><UserRound size={14} aria-hidden /> Client</span>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Walk-in Customer</option>
              {customers?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.owed > 0 ? ` (owes ${fmt(c.owed)})` : ''}</option>)}
            </select>
          </label>
          {customers?.find((c) => c.id === customerId)?.allergies && <Notice tone="danger">Allergy: {customers.find((c) => c.id === customerId)!.allergies}</Notice>}
          <dl className="sums">
            <dt>Subtotal</dt><dd>{fmt(subtotal)}</dd>
            {can('pos.discount') && <><dt><label htmlFor="disc">Discount</label></dt><dd><input id="disc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></dd></>}
            <dt className="total">Total</dt><dd className="total">{fmt(total, true)}</dd>
          </dl>
          <fieldset className="methods"><legend>Paid by</legend>
            {METHODS.map((m) => <label key={m} className={'chipbtn' + (m === method ? ' on' : '')}><input type="radio" name="pay" checked={m === method} onChange={() => setMethod(m)} /> {m}</label>)}
          </fieldset>
          {method === 'Cash' && (
            <label className="field"><span>Cash given</span><input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} placeholder={fmt(total)} /></label>
          )}
          {method === 'Cash' && change > 0 && <p className="change">Change: <b>{fmt(change, true)}</b></p>}
          {method === 'Credit' && (
            <label className="field"><span>Paid now (the rest goes on the client’s account)</span><input inputMode="decimal" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} placeholder="0" /></label>
          )}
          {problem && <Notice tone="danger">{problem}</Notice>}
          <button className="primary big-btn" onClick={() => void complete()} disabled={busy || !lines.length}>{busy ? 'Saving…' : <>Complete sale <kbd>F9</kbd></>}</button>
        </aside>
      </div>
      {receiptId && <ReceiptDialog id={receiptId} onClose={() => { setReceiptId(null); searchRef.current?.focus(); }} />}
    </>
  );
}

export function ReceiptDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useQuery('sale', id);
  return (
    <Dialog title="Receipt" onClose={onClose}>
      {data ? <Receipt sale={data.sale} settings={data.settings} /> : <p>Loading…</p>}
      <div className="row-end no-print">
        <button className="ghost" onClick={() => print()}><Printer size={16} aria-hidden /> Print</button>
        <button className="primary" onClick={onClose} autoFocus>New sale</button>
      </div>
    </Dialog>
  );
}

type Rec = Record<string, unknown>;
export function Receipt({ sale, settings }: { sale: Rec; settings: Rec }) {
  const fmt = useMoney();
  const items = (sale['items'] as { name: string; qty: number; price: number }[]) ?? [];
  const n = (k: string) => Number(sale[k]) || 0;
  return (
    <div className="receipt" id="receipt">
      <div className="c"><b>{String(settings['name'] ?? '')}</b><br />{String(settings['address'] ?? '')}<br />{String(settings['phone'] ?? '')}</div>
      {!!sale['returnOf'] && <div className="c tag">RETURN · CREDIT NOTE<br />Return of {String(sale['returnOfNumber'])}</div>}
      <div className="row between"><span>{String(sale['number'])}</span><span>{dateTimeText(String(sale['date']))}</span></div>
      <div>Served by {String(sale['cashier'])}{sale['customerName'] ? ` · ${String(sale['customerName'])}` : ''}</div>
      <hr />
      {items.map((i, k) => (
        <div key={k} className="ln"><span>{i.name}</span><span className="row between"><span>{q(i.qty)} × {fmt(i.price)}</span><span>{fmt(i.qty * i.price)}</span></span></div>
      ))}
      <hr />
      <div className="row between"><span>Subtotal</span><span>{fmt(n('subtotal'))}</span></div>
      {!!n('discount') && <div className="row between"><span>Discount</span><span>−{fmt(Math.abs(n('discount')))}</span></div>}
      {!!n('tax') && <div className="row between"><span>VAT</span><span>{fmt(n('tax'))}</span></div>}
      <div className="row between tot"><span>Total</span><span>{fmt(n('total'), true)}</span></div>
      <div className="row between"><span>{sale['returnOf'] ? 'Paid back' : 'Paid'} ({String(sale['payment'])})</span><span>{fmt(Math.abs(n('paid')))}</span></div>
      {sale['payment'] === 'Cash' && n('tendered') > n('paid') && <div className="row between"><span>Cash given · change</span><span>{fmt(n('tendered'))} · {fmt(n('tendered') - n('paid'))}</span></div>}
      {n('total') - n('paid') > 0 && <div className="row between"><span>On account</span><span>{fmt(n('total') - n('paid'))}</span></div>}
      <hr />
      <div className="c small">{String(settings['receiptFooter'] ?? '')}</div>
    </div>
  );
}
