// Sales History (src/pages/Sales.jsx) and the refund sheet (src/components/RefundSheet.jsx), as today: who sees which
// sales, the search and filters, the total net of returns, the receipt with its returns, and a refund or a return of part
// of a sale. The sheet works out what goes back with today's src/returns.js (rules/returns.js, unchanged); the data
// worker works it out again before it saves (ops.returnSale), and checks a manager's PIN or password over the limit.
import { useState, type FormEvent } from 'react';
import { Undo2, Printer, Eye, SlidersHorizontal, AlertTriangle, PackageCheck } from 'lucide-react';
import { call, useQuery } from '../../app/client.ts';
import type { Rec } from '../../data/records.ts';
import { returnable, planReturn } from '../../rules/returns.js';
import { stockParts } from '../../rules/kits.js';
import { Badge, Dialog, Empty, Loading, Notice, PageHead, dateText, dateTimeText, timeText, useMoney, useToast } from '../kit.tsx';
import { Receipt } from './POS.tsx';

const STATUSES: [string, string][] = [['', 'All statuses'], ['completed', 'Completed'], ['refunded', 'Refunded'], ['edited', 'Edited']];

export function Sales({ openId }: { openId?: string }) {
  const fmt = useMoney();
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [branch, setBranch] = useState('all');
  const [f, setF] = useState({ cashier: '', payment: '', customer: '', status: '' });
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState<string | null>(openId ?? null);
  const [refunding, setRefunding] = useState<string | null>(null);
  const { data, error } = useQuery('sales', { from, to, q, branch, ...f });
  // 100 rows, then more on request (tablekit.jsx useLoadMore), back to 100 when the search or filters change
  const [shown, setShown] = useState(100);
  const resetKey = [q, from, to, branch, f.cashier, f.payment, f.customer, f.status].join('|');
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) { setLastKey(resetKey); setShown(100); }
  const activeFilters = Object.values(f).filter(Boolean).length;
  const setFilter = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const sub = data ? `${data.count} sales${data.allSales ? ` · ${fmt(data.total ?? 0)}` : ' · your receipts from today'}` : '';
  return (
    <>
      <PageHead title="Sales History" lead={sub}>
        {data?.multiBranch && data.allSales && (
          <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
            <option value="all">All branches</option>
            {data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <button type="button" className={'ghost' + (activeFilters ? ' on' : '')} aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}><SlidersHorizontal size={16} aria-hidden /> Filters{activeFilters > 0 && <span className="badge-count">{activeFilters}</span>}</button>
      </PageHead>
      <div className="filters">
        <label className="grow">Search <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Receipt, customer, medicine…" /></label>
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {showFilters && data && (
        <div className="filters">
          <label>Cashier<select value={f.cashier} onChange={setFilter('cashier')}><option value="">All</option>{data.options.cashier.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Payment<select value={f.payment} onChange={setFilter('payment')}><option value="">All</option>{data.options.payment.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Customer<select value={f.customer} onChange={setFilter('customer')}><option value="">All</option>{data.options.customer.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Status<select value={f.status} onChange={setFilter('status')}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
      )}
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data ? <Loading /> : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Receipt</th><th>Date</th>{data.multiBranch && <th>Branch</th>}<th>Customer</th><th>Payment</th><th>Status</th><th className="num">Total</th><th>Cashier</th><th /></tr></thead>
            <tbody>
              {data.rows.slice(0, shown).map((r) => (
                <tr key={r.id} className={'click' + (r.status === 'refunded' ? ' dim' : '')} onDoubleClick={() => setView(r.id)}>
                  <td><strong>{r.number}</strong> <small className="muted cap">{r.type}</small></td>
                  <td className="nowrap">{dateText(r.date)}<br /><small className="muted">{timeText(r.date)}</small></td>
                  {data.multiBranch && <td>{r.branch}</td>}
                  <td>{r.customer}</td>
                  <td>{r.payment}{r.momoRef && <><br /><small className="muted">{r.momoRef}</small></>}</td>
                  <td>{r.status === 'refunded' ? <Badge tone="danger">refunded</Badge> : r.returnOfNumber ? <Badge tone="warn">return of {r.returnOfNumber}</Badge> : <span className="muted small">{r.status}</span>}{r.edits > 0 && <><br /><Badge tone="warn">Edited{r.edits > 1 ? ` ×${r.edits}` : ''}</Badge></>}</td>
                  <td className="num"><strong>{fmt(r.total)}</strong></td>
                  <td>{r.cashier}</td>
                  <td className="actions"><div className="row-start">
                    <button className="ghost sm" onClick={() => setView(r.id)}><Eye size={14} aria-hidden /> View</button>
                    {r.canRefund && <button className="ghost sm" onClick={() => setRefunding(r.id)}><Undo2 size={14} aria-hidden /> Refund</button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
            {data.rows.length > 0 && data.allSales && <tfoot><tr className="total-row"><td colSpan={data.multiBranch ? 6 : 5}>Total (excl. refunds) · {data.count.toLocaleString()} sales</td><td className="num">{fmt(data.total ?? 0)}</td><td colSpan={2} /></tr></tfoot>}
          </table>
          {data.rows.length > shown && <div className="row-start"><span className="muted small">Showing {shown.toLocaleString()} of {data.rows.length.toLocaleString()}</span><button type="button" className="ghost sm" onClick={() => setShown(shown + 100)}>Show {Math.min(100, data.rows.length - shown).toLocaleString()} more</button></div>}
          {!data.rows.length && <Empty>{(q || from || to || activeFilters) ? 'No sales match. Try another receipt number, customer, filter or date.' : 'No sales yet. Every sale rung up at the POS appears here with its receipt, to reprint, refund or correct.'}</Empty>}
        </div>
      )}
      {view && !refunding && <SaleDetails id={view} onClose={() => setView(null)} onRefund={() => setRefunding(view)} />}
      {refunding && <RefundSheet id={refunding} onCancel={() => setRefunding(null)} onDone={(openNext) => { setRefunding(null); setView(openNext); }} />}
    </>
  );
}

/** The receipt and its actions (Sales.jsx saleDetails) */
function SaleDetails({ id, onClose, onRefund }: { id: string; onClose: () => void; onRefund: () => void }) {
  const { data } = useQuery('sale', id);
  if (!data) return <Dialog title="Receipt" onClose={onClose}><Loading /></Dialog>;
  const sale = data.sale;
  return (
    <Dialog title={`Receipt ${String(sale['number'])}`} onClose={onClose}>
      <Receipt sale={sale} settings={data.settings} returns={data.returns} />
      <div className="row-end no-print">
        {!!sale['imported'] && <small className="muted">Copied from {String(sale['imported'])}</small>}
        {data.canRefund && <button className="primary danger" onClick={onRefund}><Undo2 size={16} aria-hidden /> {data.returns.length ? 'Return more' : 'Refund or return'}</button>}
        <button className="primary" onClick={() => print()}><Printer size={16} aria-hidden /> Print</button>
      </div>
    </Dialog>
  );
}

export const REFUND_REASONS = ['Customer returned it', 'Wrong medicine or strength', 'Wrong price or quantity', 'Side effect or reaction', 'Sold twice by mistake', 'Other'];
const num = (v: unknown) => Number(v) || 0;

/** What goes back to the customer, what debt is cancelled, what the insurer is no longer billed (RefundSheet.jsx) */
export function refundMoney(sale: Rec) {
  const ins = sale['insurance'] as Rec | undefined;
  const insurer = ins ? Math.max(0, num(ins['share'])) : 0;
  const paid = num(sale['paid'] ?? sale['total']);
  return { back: paid, insurer, unpaid: Math.max(0, num(sale['total']) - paid - insurer) };
}
/** How the money goes back, in the cashier's words */
export function refundHow(sale: Rec, back: number, fmt: (v: number) => string) {
  if (back <= 0) return 'Nothing was paid, so no money goes back.';
  const p = String(sale['payment'] || 'Cash');
  if (/mobile|momo|airtel|mtn/i.test(p)) return `Send ${fmt(back)} back to the customer by Mobile Money. RxPOS records the refund; it does not send the money.`;
  if (/cash/i.test(p)) return `Give ${fmt(back)} back from the cash drawer.`;
  return `Pay ${fmt(back)} back the way it was paid (${p}).`;
}
/** How money goes back to several tenders (a split sale) */
export function howBack(tenders: { amount: number; type: string; method: string }[], fmt: (v: number) => string) {
  const parts = tenders.filter((t) => t.amount > 0).map((t) => `${fmt(t.amount)} ${/cash/i.test(t.type) ? 'in cash from the drawer' : `by ${t.method}`}`);
  return parts.length ? `Give back ${parts.join(' and ')}. RxPOS records it; money other than cash is paid back by hand.` : 'Nothing was paid, so no money goes back.';
}

type Open = { line: number; item: Rec; sold: number; returned: number; left: number; step: number };
type Plan = { ok: boolean; error?: string; full?: boolean; items: Rec[]; tenders: { amount: number; type: string; method: string }[]; total: number; back: number; insurer: number; unpaid: number };

/** The refund sheet: before a refund, one sheet shows exactly what happens and asks why */
function RefundSheet({ id, onCancel, onDone }: { id: string; onCancel: () => void; onDone: (open: string | null) => void }) {
  const { data } = useQuery('sale', id);
  if (!data) return <Dialog title="Refund" onClose={onCancel}><Loading /></Dialog>;
  return <RefundForm data={data} onCancel={onCancel} onDone={onDone} />;
}

function RefundForm({ data, onCancel, onDone }: { data: { sale: Rec; returns: Rec[]; settings: Rec; batchNames: Record<string, string>; closedDay: boolean; approval: { limit: number; approvers: { id: string; name: string }[] } | null }; onCancel: () => void; onDone: (open: string | null) => void }) {
  const fmtM = useMoney();
  const fmt = (v: number) => fmtM(v);
  const { sale, returns, approval, closedDay } = data;
  const decimals = num(data.settings['decimals']);
  const [approver, setApprover] = useState('');
  const [secret, setSecret] = useState('');
  const [approveErr, setApproveErr] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Nov 2026 audit item 6 (src/returns.js): how much of each line goes back, in whole packs / kits; all of it at first
  const open = returnable(sale, returns) as Open[];
  const [take, setTake] = useState<Record<number, number | ''>>(() => Object.fromEntries(open.map((x) => [x.line, x.left / x.step])));
  const picks = open.map((x) => ({ line: x.line, qty: (Number(take[x.line]) || 0) * x.step })).filter((p) => p.qty > 0);
  // a sale with no lines left to pick (an old record without items) is refunded whole, as before
  const plan = (!returns.length && !open.length ? { ok: true, full: true, items: [], tenders: [], total: num(sale['total']), ...refundMoney(sale) } : planReturn(sale, returns, picks, decimals)) as Plan;
  const whole = !returns.length && plan.ok && !!plan.full;
  const batchNo = (bid: string | null) => (bid ? data.batchNames[bid] || 'batch' : 'no batch');
  const { back, insurer, unpaid } = plan.ok ? plan : { back: 0, insurer: 0, unpaid: 0 };
  const needApproval = !!approval && back > approval.limit;
  const why = reason === 'Other' ? note.trim() : [reason, note.trim()].filter(Boolean).join(': ');
  const ready = plan.ok && !!reason && (reason !== 'Other' || !!note.trim());
  const go = async (e: FormEvent) => {
    e.preventDefault(); if (!ready || busy) return;
    let by: { userId: string; secret: string } | undefined;
    if (needApproval) {
      const a = approval!.approvers.find((x) => x.id === approver);
      if (!a || !secret) { setApproveErr('Choose the manager and enter their PIN or password.'); return; }
      by = { userId: a.id, secret };
    }
    setBusy(true);
    try {
      const r = await call('returnSale', String(sale.id), whole ? null : picks, why, by);
      toast('ok', whole ? `${String(sale['number'])} refunded and items returned to stock` : `${String(r['number'])}: returned and put back into stock`);
      onDone(whole ? null : String(r.id));
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      if (/PIN or password/.test(m)) { setApproveErr(m); setSecret(''); return; }
      // today's words: refused (already refunded, part returned since) is a warning; a failure says nothing was done
      if (/nothing was changed/.test(m)) { toast('warn', m); onDone(null); return; }
      toast('danger', whole ? `${String(sale['number'])} was NOT refunded: ${m}` : `Nothing was returned: ${m}`);
    } finally { setBusy(false); }
  };
  const unitWord = (x: Open) => { const i = x.item; return i['kit'] ? 'kit' : i['pack'] ? String((i['pack'] as Rec)['name']).toLowerCase() : ''; };
  const planned = new Map(plan.ok ? plan.items.map((i) => [num(i['line']), i]) : []);
  const comps = (i: Rec) => (((i['kit'] as Rec | undefined)?.['components'] as Rec[]) ?? []);
  return (
    <Dialog title={`Refund ${String(sale['number'])}`} onClose={onCancel} wide>
      <form className="form refund-sheet" onSubmit={(e) => void go(e)}>
        <div className="muted small">{dateTimeText(String(sale['date']))} · {String(sale['customerName'] || 'Walk-in')} · sold by {String(sale['cashier'] || '—')}</div>
        {closedDay && <Notice tone="warn"><AlertTriangle size={16} aria-hidden /> This sale is in a closed day. The refund counts today, and the owner sees it among the sales to check.</Notice>}
        {returns.length > 0 && <Notice tone="info">Returned before: {returns.map((r) => `${String(r['number'])} (${fmt(-num(r['total']))})`).join(', ')}. What is left can be returned now.</Notice>}
        <div className="tbl-wrap">
          <table className="tbl compact">
            <thead><tr><th>Medicine</th><th className="num">Sold</th><th className="num">Return</th><th className="num">Amount</th><th>Back to stock</th></tr></thead>
            <tbody>
              {open.map((x) => {
                const i = x.item, p = planned.get(x.line), max = x.left / x.step, w = unitWord(x);
                return (
                  <tr key={x.line}>
                    <td>{String(i['name'])}{!!i['kit'] && <div className="small muted">{comps(i).map((c) => String(c['name'])).join(', ')}</div>}</td>
                    <td className="num">{x.step > 1 ? `${num(i['qty']) / x.step} ${w}` : num(i['qty'])}{x.returned > 0 && <div className="small muted">{x.returned / x.step} back already</div>}</td>
                    <td className="num"><input type="number" className="qty" aria-label={`Return how many of ${String(i['name'])}`} min="0" max={max} step="1" value={take[x.line] ?? ''} onChange={(e) => setTake({ ...take, [x.line]: e.target.value === '' ? '' : Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))) })} />{w && <small className="muted"> {w}{max === 1 ? '' : 's'} of {max}</small>}</td>
                    <td className="num">{fmt(num(i['qty']) ? ((num(i['qty']) * num(i['price']) - num(i['discount'])) * ((Number(take[x.line]) || 0) * x.step)) / num(i['qty']) : 0)}</td>
                    <td className="small">{p ? (stockParts(p) as { productId: string; batchId: string | null; qty: number }[]).map((a, k) => <div key={k}>{i['kit'] ? `${-a.qty} × ${String(comps(i).find((c) => String(c['id']) === a.productId)?.['name'] ?? 'item')} · ` : `${-a.qty} · `}{batchNo(a.batchId)}</div>) : <span className="muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!plan.ok && <p className="small text-warn" role="alert">{plan.error}</p>}
        <div className="refund-money">
          <div className="row between"><span>Sale total</span><strong>{fmt(num(sale['total']))}</strong></div>
          {!whole && plan.ok && <div className="row between"><span>{plan.full ? 'The rest of the sale' : 'Part of the sale'} returned</span><strong>{fmt(plan.total)}</strong></div>}
          <div className="row between grand refund-amount"><span>Money back to the customer</span><strong className="num">{fmt(back)}</strong></div>
          {unpaid > 0.005 && <div className="row between"><span>Unpaid balance cancelled</span><span>{fmt(unpaid)}</span></div>}
          {insurer > 0.005 && <div className="row between"><span>No longer billed to {String((sale['insurance'] as Rec)['insurer'] || 'the insurer')}</span><span>{fmt(insurer)}</span></div>}
          <p className="small">{plan.ok && plan.tenders.length > 1 ? howBack(plan.tenders, fmt) : refundHow(sale, back, fmt)}</p>
          <p className="small muted"><PackageCheck size={14} aria-hidden /> {whole ? 'Every item goes back into stock, in the batch it came from.' : 'What is returned goes back into stock, in the batch it came from. A credit note is printed for it; the sale stays as it was.'}</p>
        </div>
        <label className="field"><span>Why is it refunded?</span>
          <select value={reason} onChange={(e) => setReason(e.target.value)} required autoFocus>
            <option value="">Choose a reason…</option>
            {REFUND_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="field"><span>{reason === 'Other' ? 'Say why' : 'Note (optional)'}</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} required={reason === 'Other'} placeholder={reason === 'Side effect or reaction' ? 'What happened (also record it on the customer)' : ''} /></label>
        {needApproval && (
          <fieldset className="refund-approve">
            <legend>A manager must approve a refund over {fmt(approval!.limit)}</legend>
            {approval!.approvers.length ? <>
              <label className="field"><span>Manager</span>
                <select value={approver} onChange={(e) => { setApprover(e.target.value); setApproveErr(''); }} required>
                  <option value="">Choose…</option>
                  {approval!.approvers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select></label>
              <label className="field"><span>Their PIN or password</span>
                <input type="password" autoComplete="off" value={secret} onChange={(e) => { setSecret(e.target.value); setApproveErr(''); }} required /></label>
            </> : <p className="small">This pharmacy has no other manager to approve it. Ask a manager to do the refund.</p>}
            {approveErr && <p className="small text-danger" role="alert">{approveErr}</p>}
          </fieldset>
        )}
        <div className="row-end">
          <button type="button" className="ghost" onClick={onCancel}>Keep the sale</button>
          <button type="submit" className="primary danger" disabled={!ready || busy || (needApproval && !approval!.approvers.length)}><Undo2 size={16} aria-hidden /> {whole ? `Refund ${fmt(back)}` : `Return and give back ${fmt(back)}`}</button>
        </div>
      </form>
    </Dialog>
  );
}
