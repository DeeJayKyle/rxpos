import { count as countOf } from '../plural.ts';
import PendingPayments from '../components/PendingPayments.tsx';
import { rewardLines, pointsLine, rewardOf } from '../loyalty.ts';
import { useState, useEffect, useMemo, useRef } from 'react';
import { closedSet, inClosedDay } from '../dayclose.ts';
import { useLocation } from 'react-router-dom';
import { Download, Printer, Undo2, Eye, Pencil, Trash2, Plus, History, FileText, PauseCircle, SlidersHorizontal, Ellipsis } from 'lucide-react';
import { useStore, uid, dayOf, downloadFile, toCSV, put, move, now, audit, allocate, MAIN_BRANCH, DEFAULT_PAYMENT_METHODS } from '../store.tsx';
import { useOlderHistory, olderNote } from '../history.ts';
import { ViewSwitch, BoardView, GalleryView, savedView, saveView } from '../components/DataViews.tsx';
import { saleStatus } from '../components/BentoDashboard.tsx';
import { Modal, SearchBox, Empty, PdfButton, ReceiptPdfButton, PayChip, useSort, SubViews, WhoChanged, ExportMenu, moneyCell } from '../ui.tsx';
import { VirtualRows } from '../virtualrows.tsx';
import { useLoadMore, useColumns, ColTh, BulkBar, useSwipe, useWide, DetailsPane } from '../tablekit.tsx';
import { DateRange } from '../forms.tsx';
import { toast } from '../feedback.tsx';
import { Barcode } from '../barcode.tsx';
import { stockParts, kitContents } from '../kits.ts';
import { unitScaleAt, unitChangedSince } from '../packs.ts';
import RefundSheet, { REFUND_APPROVE_ABOVE } from '../components/RefundSheet.tsx';
import { useManagerApproval } from '../components/ManagerApproval.tsx';
import { cartSubtotal, lineTotal, taxOf, round } from '../money.ts';
import { receiptVatRows, lineMark, showsVat, saleTax, categoryOf } from '../tax.ts';
import { isSplit, payLabel, paidWith } from '../tenders.ts';
import { returnsOf, planReturn, returnRecord, fullyReturned } from '../returns.ts';
// step 22: what the client still owes on a sale (an insurer's share is billed to the insurer); shown on the receipt
// even after a refund, as before
const billed = (s: any) => (s.insurance ? Math.max(0, Number(s.insurance.share) || 0) : 0);
const unpaid = (s: any) => s.total - (s.paid ?? s.total) - billed(s);
import DraftsList, { useDraftCount } from './Drafts.tsx';
import { useListControls, useContextMenu } from '../listcontrols.tsx';
import { Copy } from 'lucide-react';
import { pharmacyLogo } from '../logo.tsx';
import { Qr } from '../qr.tsx';
import { efrisOn, fiscalText } from '../efris.ts';
import { kickEfris } from '../efrisqueue.tsx';
import { showDate, showDateTime, dateLocale, friendlyWord } from '../showdate.ts';
import { printReceipt, isDirect } from '../printer.ts';

/** Thermal-printer friendly receipt (58 mm or 80 mm, set in Settings). */
export function Receipt({ sale }: any) {
  const { db, fmt } = useStore();
  const s = db.settings;
  const isProforma = sale.proforma || String(sale.number).startsWith('PF');
  const branch = db.branches.find((b: any) => b.id === (sale.branchId || MAIN_BRANCH));
  return (
    <div className={'receipt print-area paper-' + (s.paperWidth || 80) + ' receipt-' + (s.receiptStyle || 'classic')}>
      <div className="center">
        {pharmacyLogo(db) && <img className="receipt-logo" src={pharmacyLogo(db)} alt="" />}
        <strong className="receipt-title">{s.name}</strong>
        {db.branches.length > 1 && branch && <div>{branch.name}</div>}
        {((db.branches.length > 1 && branch?.address) ? branch.address : s.address) && <div>{(db.branches.length > 1 && branch?.address) ? branch.address : s.address}</div>}
        {s.phone && <div>Tel: {s.phone}</div>}
        {s.tin && <div>TIN: {s.tin}</div>}
        {isProforma && <div className="receipt-tag">PROFORMA INVOICE</div>}
        {sale.training && <div className="receipt-tag">TRAINING – NOT A SALE</div>}
        {sale.returnOf && <div className="receipt-tag">RETURN · CREDIT NOTE</div>}
        {sale.returnOf && <div>Return of {sale.returnOfNumber}</div>}
        <div>{sale.number} · {showDateTime(sale.date)}</div>
        <div>{isProforma ? 'Prepared by' : 'Served by'}: {sale.cashier || sale.createdBy}</div>
        {sale.desk && <div>Token {sale.desk.token} · dispensed by {sale.desk.by}</div>}
        {sale.customerName && sale.customerName !== 'Walk-in Customer' && <div>Customer: {sale.customerName}</div>}
      </div>
      <div className="receipt-rule" />
      <table>
        <tbody>
          {sale.items.map((i: any) => (
            <tr key={i.id}>
              <td>{i.name}<br /><small>{i.pack ? `${i.pack.count} × ${i.pack.name} (${i.pack.size}) @ ${fmt(i.pack.price)}` : `${i.qty} × ${fmt(i.price)}`}{i.alloc?.length === 1 && i.alloc[0].batch ? ` · B/N ${i.alloc[0].batch}` : ''}{i.alloc?.[0]?.expiry ? ` · Exp ${showDate(i.alloc[0].expiry)}` : ''}</small>{i.kit && <><br /><small className="receipt-kit">KIT · {kitContents(i)}</small></>}{i.directions && <><br /><small className="receipt-dir">{[i.directions.dose, i.directions.freq, i.directions.days && `for ${i.directions.days} days`].filter(Boolean).join(' ')}{i.directions.notes?.length ? ` · ${i.directions.notes.join(', ')}` : ''}</small></>}</td>
              <td className="num">{fmt(i.qty * i.price)}{lineMark(sale, i) && <small className="vat-mark"> {lineMark(sale, i)}</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="receipt-rule" />
      <div className="row between"><span>Subtotal</span><span>{fmt(sale.subtotal)}</span></div>
      {sale.discount > 0 && <div className="row between"><span>Discount</span><span>-{fmt(sale.discount)}</span></div>}
      {rewardLines(sale).map(([l, v]) => <div key={l} className="row between"><span>{l}</span><span>-{fmt(v)}</span></div>)}
      {receiptVatRows(sale, fmt).map(([k, v]) => <div key={k} className="row between"><span>{k}</span><span>{v}</span></div>)}
      <div className="row between grand"><span>TOTAL</span><span>{fmt(sale.total)}</span></div>
      {!isProforma && pointsLine(sale) && <div className="row between receipt-points"><span>{pointsLine(sale)}</span></div>}
      {!isProforma && sale.returnOf && (isSplit(sale) ? sale.payments : [{ method: sale.payment, amount: sale.paid ?? sale.total }]).filter((p: any) => p.amount && p.type !== 'credit').map((p, k) => <div key={k} className="row between"><span>Paid back ({p.method})</span><span>{fmt(-p.amount)}</span></div>)}
      {!isProforma && sale.returnOf && unpaid(sale) < -0.005 && <div className="row between"><span>Taken off the balance on credit</span><span>{fmt(-unpaid(sale))}</span></div>}
      {!isProforma && !sale.returnOf && isSplit(sale) && sale.payments.map((p, k) => <div key={k} className="row between"><span>{p.type === 'credit' ? 'On credit' : `Paid (${p.method})`}</span><span>{fmt(p.amount)}</span></div>)}
      {!isProforma && !sale.returnOf && isSplit(sale) && sale.tendered > sale.paid && <div className="row between"><span>Change</span><span>{fmt(sale.tendered - sale.paid)}</span></div>}
      {!isProforma && !sale.returnOf && !isSplit(sale) && <div className="row between"><span>Paid ({sale.payment})</span><span>{fmt(sale.payment === 'Cash' ? sale.tendered : sale.paid ?? sale.total)}</span></div>}
      {!isProforma && !sale.returnOf && sale.payment === 'Cash' && sale.tendered > (sale.paid ?? sale.total) && <div className="row between"><span>Change</span><span>{fmt(sale.tendered - (sale.paid ?? sale.total))}</span></div>}
      {!isProforma && sale.insurance && <div className="row between"><span>{sale.insurance.insurer} ({sale.insurance.scheme})</span><span>{fmt(billed(sale))}</span></div>}
      {!isProforma && sale.insurance && <div className="small">Member no. {sale.insurance.memberNo}</div>}
      {!isProforma && !isSplit(sale) && unpaid(sale) > 0.005 && <div className="row between"><span>Balance on credit</span><span>{fmt(unpaid(sale))}</span></div>}
      {!isProforma && !sale.returnOf && returnsOf(sale, db.sales).map((r: any) => <div key={r.id} className="row between small"><span>Returned {r.number}{r.date ? ` · ${new Date(r.date).toLocaleDateString(dateLocale(), { dateStyle: 'medium' })}` : ''}</span><span>{fmt(r.total)}</span></div>)}
      {sale.momo?.txid && <div className="row between"><span>{sale.momo.provider === 'airtel' ? 'Airtel' : 'MoMo'} Ref</span><span>{sale.momo.txid}</span></div>}
      {sale.momo && <div className="small muted">{sale.momo.confirmed ? 'Payment confirmed by the mobile network' : sale.momo.manual ? 'Payment recorded by staff (transaction ID from the customer; not confirmed by the network)' : ''}</div>}
      {sale.status === 'refunded' && <div className="center receipt-tag">REFUNDED</div>}
      {sale.status === 'refunded' && (sale.refundedAt || sale.refundReason) && <div className="center small muted no-print">{[sale.refundedAt && `On ${showDateTime(sale.refundedAt)}`, sale.refundedBy && `by ${sale.refundedBy}`, sale.refundReason].filter(Boolean).join(' · ')}</div>}
      {!isProforma && !sale.training && <FiscalBlock sale={sale} />}
      <div className="receipt-barcode"><Barcode value={sale.number} height={34} module={1.6} /></div>
      <p className="center">{isProforma ? 'Prices valid for 7 days.' : s.receiptFooter}</p>
    </div>
  );
}

/** The sale's URA EFRIS fiscal receipt (src/efris.ts): FDN, verification code and QR, or that it is still to come */
export const fiscalOf = (db: any, sale: any) => (db.fiscal || []).find((f: any) => f.id === sale?.id) || null;
export function FiscalBlock({ sale }: any) {
  const { db } = useStore();
  const f = fiscalOf(db, sale);
  if (!f && (!efrisOn(db.settings) || sale?.returnOf)) return null;
  if (f?.kind === 'credit') return <div className="receipt-fiscal center small"><div className="receipt-rule" /><div className="receipt-tag">URA EFRIS credit note{f.env === 'test' ? ' (TEST)' : ''}</div>{fiscalText(f).map((l) => <div key={l}>{l}</div>)}</div>;
  if (f?.status !== 'issued') {
    return <div className="receipt-fiscal center small">{f?.status === 'failed' ? <><b>Not fiscalised:</b> {f.error}<span className="no-print"> (tried again later)</span></> : 'URA EFRIS fiscal receipt pending: reprint this receipt once the till is online.'}</div>;
  }
  return (
    <div className="receipt-fiscal center">
      <div className="receipt-rule" />
      <div className="receipt-tag">URA EFRIS e-receipt{f.env === 'test' ? ' (TEST)' : ''}</div>
      {fiscalText(f).map((l) => <div key={l} className="small">{l}</div>)}
      {f.creditNote && !f.creditNote.fdn && <div className="small">Credit note: {f.creditNote.status === 'pending' ? 'waiting for URA approval' : f.creditNote.status}{f.creditNote.error ? ' · ' + f.creditNote.error : ''}</div>}
      {f.qr && <div className="receipt-qr"><Qr text={f.qr} label="URA EFRIS verification QR code" /></div>}
    </div>
  );
}

/** Print a receipt the way This device → Receipt printer says: straight to the thermal printer (and the cash drawer on
 * a cash sale), or the print dialog. A failed direct print opens the dialog instead, with a note why. */
export function useReceiptPrinter() {
  const { db, fmt } = useStore();
  return (sale: any, { cash = false, dialog }: Record<string, any> = {}) => {
    const s = db.settings;
    const branch = db.branches.find((b: any) => b.id === (sale.branchId || MAIN_BRANCH));
    const multi = db.branches.length > 1;
    const sl = sale.proforma || String(sale.number).startsWith('PF') ? { ...sale, proforma: true } : sale;
    return printReceipt(sl, {
      settings: s, fmt, when: showDateTime(sale.date), cash, fiscal: fiscalOf(db, sale),
      branchName: multi && branch ? branch.name : '',
      address: (multi && branch?.address ? branch.address : s.address) || '',
    }, { dialog, onFallback: (e: any) => toast(`Receipt printer: ${e.message}. The print dialog opened instead.`, 'warn') });
  };
}

/** Full-page (A4) invoice for a sale: for insurers, companies and anyone who needs more than a till slip */
export function SaleInvoice({ sale }: any) {
  const { db, fmt } = useStore();
  const s = db.settings;
  const branch = db.branches.find((b: any) => b.id === (sale.branchId || MAIN_BRANCH));
  const cust = db.customers.find((c: any) => c.id === sale.customerId);
  const due = unpaid(sale); // step 22: an insurer's share is billed to the insurer, not due from the client
  return (
    <div className="invoice-doc print-area paper-210">
      <div className="invoice-head">
        <div>
          {pharmacyLogo(db) && <img className="receipt-logo" src={pharmacyLogo(db)} alt="" />}
          <strong className="invoice-name">{s.name}</strong>
          {db.branches.length > 1 && branch && <div>{branch.name}</div>}
          {((db.branches.length > 1 && branch?.address) ? branch.address : s.address) && <div>{(db.branches.length > 1 && branch?.address) ? branch.address : s.address}</div>}
          {s.phone && <div>Tel: {s.phone}</div>}
          {s.tin && <div>TIN: {s.tin}</div>}
        </div>
        <div className="invoice-meta">
          <h2>INVOICE</h2>
          <div>No. <b>{sale.number}</b></div>
          <div>Date: {showDateTime(sale.date)}</div>
          <div>Served by: {sale.cashier}</div>
          {sale.status === 'refunded' && <div className="receipt-tag">REFUNDED</div>}
        </div>
      </div>
      <div className="invoice-to"><small>Bill to</small><b>{sale.customerName || 'Walk-in customer'}</b>{cust?.phone && <span>Tel: {cust.phone}</span>}{cust?.address && <span>{cust.address}</span>}</div>
      <table className="invoice-lines">
        <thead><tr><th>#</th><th>Description</th><th>Batch / expiry</th><th className="num">Qty</th><th className="num">Unit price</th>{showsVat(sale) && <th>VAT</th>}<th className="num">Amount</th></tr></thead>
        <tbody>{sale.items.map((i: any, n: any) => (
          <tr key={n}><td>{n + 1}</td><td>{i.name}{i.kit && <><br /><small>{kitContents(i)}</small></>}</td><td>{(i.kit ? i.kit.components.flatMap((c: any) => c.alloc || []) : i.alloc || []).map((a: any) => [a.batch, a.expiry].filter(Boolean).join(' · ')).filter(Boolean).join(', ') || '—'}</td><td className="num">{i.qty}</td><td className="num">{fmt(i.price)}</td>{showsVat(sale) && <td>{lineMark(sale, i)}</td>}<td className="num">{fmt(i.qty * i.price)}</td></tr>
        ))}</tbody>
      </table>
      <div className="invoice-totals">
        <div><span>Subtotal</span><span>{fmt(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div><span>Discount</span><span>-{fmt(sale.discount)}</span></div>}
        {rewardLines(sale).map(([l, v]) => <div key={l}><span>{l}</span><span>-{fmt(v)}</span></div>)}
        {receiptVatRows(sale, fmt).map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}
        <div className="grand"><span>Total</span><span>{fmt(sale.total)}</span></div>
        <div><span>Paid ({payLabel(sale)}{sale.momo?.txid ? ` · ref ${sale.momo.txid}` : ''})</span><span>{fmt(sale.paid ?? sale.total)}</span></div>
        {sale.insurance && <div><span>Billed to {sale.insurance.insurer} ({sale.insurance.scheme} · member {sale.insurance.memberNo})</span><span>{fmt(billed(sale))}</span></div>}
        {due > 0 && <div className="grand"><span>Balance due</span><span>{fmt(due)}</span></div>}
      </div>
      {sale.momo && <p className="small">{sale.momo.confirmed ? 'Payment confirmed by the mobile network.' : 'Payment recorded by staff (not confirmed by the mobile network).'}</p>}
      <div className="invoice-sign"><span>Received by ____________________</span><span>Signature &amp; stamp ____________________</span></div>
      {s.receiptFooter && <p className="center small">{s.receiptFooter}</p>}
    </div>
  );
}

/** Print a receipt or an invoice straight from a list row: render it off screen, print, then remove it */
export function usePrintSale(): [any, (sale: any, kind: string) => void] {
  const [job, setJob] = useState<any>(null);
  useEffect(() => {
    if (!job) return;
    // only this document prints (not a receipt open in a dialog behind it)
    document.body.classList.add('printing-job');
    const t = setTimeout(() => { window.print(); setJob(null); }, 60);
    return () => { clearTimeout(t); document.body.classList.remove('printing-job'); };
  }, [job]);
  const node = job ? <div className="print-stage">{job.kind === 'invoice' ? <SaleInvoice sale={job.sale} /> : <Receipt sale={job.sale} />}</div> : null;
  const direct = useReceiptPrinter();
  return [node, (sale: any, kind: any) => (kind !== 'invoice' && isDirect() ? direct(sale, { dialog: () => setJob({ sale, kind }) }) : setJob({ sale, kind }))];
}

const STATUSES = [['', 'All statuses'], ['completed', 'Completed'], ['refunded', 'Refunded'], ['edited', 'Edited']];

export default function Sales() {
  const { db: localDb, syncCfg, update, fmt, user, branchId, can, numberFor } = useStore();
  // step 18: a closed day's sales can't be edited or refunded (the owner, 2 Jan 2027): an administrator reopens the day first
  const location = useLocation();
  const [q, setQ] = useState(location.state?.q || '');
  const [from, setFrom] = useState(location.state?.from || '');
  const [to, setTo] = useState(location.state?.to || '');
  // stage 4 of the faster sync: a 'From' date before this device's window brings those sales from the cloud
  // (src/history.ts); with no 'From' date the list is what this device holds
  const older = useOlderHistory(localDb, syncCfg, from || localDb?._window?.W || '', ['sales']);
  const db = older.db;
  const closed = useMemo(() => closedSet(db.dayCloses), [db.dayCloses]);
  const locked = (s: any) => inClosedDay(s, closed, dayOf);
  const [editing, setEditing] = useState<any>(null);
  const [branch, setBranch] = useState(branchId);
  useEffect(() => { setBranch(branchId); }, [branchId]); // another branch chosen at the top of the screen
  const [view, setView] = useState<any>(null);
  const [tab, setTab] = useState(location.state?.tab || 'sales');
  const draftCount = useDraftCount('sale');
  const [f, setF] = useState({ cashier: '', payment: '', customer: '', status: '' });
  const setFilter = (k: any) => (e: any) => setF({ ...f, [k]: e.target.value });
  // 1.16.0 (the owner's clean-up): cashier, payment, customer and status behind one Filters button
  const [showFilters, setShowFilters] = useState(false);
  const cur = db.settings?.currency || '';
  const activeFilters = Object.values(f).filter(Boolean).length;
  const onlyEdited = f.status === 'edited';
  const [printNode, printSale] = usePrintSale();
  const printReceiptNow = useReceiptPrinter();
  const phoneOf = (s: any) => db.customers.find((c: any) => c.id === s.customerId)?.phone || '';

  const ql = q.toLowerCase();
  // roles review (30 Nov 2026): without "See all sales" a person sees only their own receipts from today (to reprint
  // one), with no day total
  const allSales = can('sales.view');
  const mine = (s: any) => (s.cashier === user.name || s.createdBy === user.name || s.desk?.by === user.name) && dayOf(s.date) === dayOf(now());
  const inScope = db.sales.filter((s: any) => (allSales || mine(s)) && (branch === 'all' || (s.branchId || MAIN_BRANCH) === branch) && (!from || dayOf(s.date) >= from) && (!to || dayOf(s.date) <= to));
  const opts = (k: any) => (k === 'payment' ? [...new Set<any>(inScope.flatMap((s: any) => (isSplit(s) ? s.payments.map((p) => p.method) : [s.payment])).filter(Boolean))].sort() : [...new Set<any>(inScope.map((s: any) => s[k]).filter(Boolean))].sort());
  const rows = inScope.filter((s: any) =>
    (!q || [s.number, s.customerName, s.cashier, payLabel(s), s.type, s.returnOfNumber, s.momo?.txid, ...s.items.map((i: any) => i.name)].join(' ').toLowerCase().includes(ql)) &&
    (!f.cashier || s.cashier === f.cashier) && (!f.payment || paidWith(s, f.payment)) && (!f.customer || s.customerName === f.customer) &&
    (!f.status || (f.status === 'edited' ? s.edits?.length > 0 : f.status === 'refunded' ? s.status === 'refunded' : s.status !== 'refunded')));
  const valid = rows.filter((s: any) => s.status !== 'refunded'); // returns of part of a sale (negative) included: the total is net of them
  const saleCount = valid.filter((s: any) => !s.returnOf).length;
  const sorted = useSort(rows, { number: (s: any) => s.number, date: (s: any) => s.date, customer: (s: any) => s.customerName || '', cashier: (s: any) => s.cashier || '', payment: (s: any) => payLabel(s), total: (s: any) => s.total, branch: (s: any) => db.branches.find((b: any) => b.id === (s.branchId || MAIN_BRANCH))?.name || '', phone: (s: any) => phoneOf(s) || '', status: (s: any) => (s.status === 'refunded' ? 'refunded' : s.returnOf ? 'return' : s.status || '') }, 'date', -1, 'sales');
  // UI batch 3: 100 rows then more as the list scrolls (C7), columns chosen and ordered on this device (C2)
  const page = useLoadMore(sorted.rows, { resetKey: [q, from, to, branch, f.cashier, f.payment, f.customer, f.status, sorted.by, sorted.dir].join('|') });
  const colsK = useColumns('sales', [{ id: 'number', label: 'Receipt', fixed: true }, { id: 'date', label: 'Date' }, ...(db.branches.length > 1 ? [{ id: 'branch', label: 'Branch' }] : []), { id: 'customer', label: 'Customer' }, { id: 'phone', label: 'Phone' }, { id: 'payment', label: 'Payment' }, { id: 'status', label: 'Status' }, { id: 'total', label: 'Total' }, { id: 'cashier', label: 'Cashier' }]);
  const wide = useWide(); // C8: the receipt beside the list on wide screens
  const swipe = useSwipe(); // C10: phones: swipe a sale for Print / Refund
  // the owner's request: keys, double-click and right-click on the sales too (src/listcontrols.tsx)
  const searchRef = useRef<any>(null);
  // Nov 2026: a return (credit note), a sale paid several ways or one with returns is refunded or returned, not edited
  const canEditSale = (x: any) => x.status !== 'refunded' && !x.returnOf && !isSplit(x) && !returnsOf(x, db.sales).length && can('sales.edit') && !locked(x);
  const canRefund = (x: any) => x.status !== 'refunded' && !x.returnOf && !x.imported && can('sales.refund') && !fullyReturned(x, returnsOf(x, db.sales));
  const lc = useListControls({ rows: page.rows, onOpen: (x: any) => setView(x), onEdit: (x: any) => canEditSale(x) && setEditing(x), searchRef, onClearSearch: () => setQ(''), enabled: tab === 'sales' });
  const menu = useContextMenu();
  const [dv, setDv] = useState(() => savedView('sales'));
  const pickView = (v: any) => { setDv(v); saveView('sales', v); };
  const saleCard = (s: any) => { const [st, cls] = saleStatus(s); return { title: s.number + ' · ' + (s.customerName || 'Walk-in'), sub: `${showDateTime(s.date)} · ${s.cashier || ''}`, value: fmt(s.total),
    chips: [cls !== 'paid' && [st, cls === 'owing' ? 'warn' : 'danger'], s.returnOf && [`Return of ${s.returnOfNumber}`, 'warn'], s.payment && [payLabel(s)], s.edits?.length && ['Edited', 'warn'], [`${s.items.length} item${s.items.length === 1 ? '' : 's'}`]].filter(Boolean) }; };
  // 2026-12 audit: a receipt open beside the list leaves too little room for every column
  const shownCols = view && wide ? colsK.shown.filter((id: any) => ['number', 'date', 'customer', 'status', 'total'].includes(id)) : colsK.shown;
  const saleMenu = (e: any, x: any) => menu.open(e, [
    { label: 'View', Icon: Eye, keyId: 'list:open', run: () => setView(x) },
    { label: 'Print the receipt', Icon: Printer, run: () => printSale(x, 'receipt') },
    { label: 'Print an invoice (A4)', Icon: FileText, run: () => printSale(x, 'invoice') },
    canEditSale(x) && { label: 'Edit', Icon: Pencil, keyId: 'list:edit', run: () => setEditing(x) },
    { label: 'Copy the receipt number', Icon: Copy, run: () => navigator.clipboard?.writeText(x.number).then(() => toast('Copied'), () => toast('Could not copy', 'warn')) },
    canRefund(x) && '-',
    canRefund(x) && { label: 'Refund…', Icon: Undo2, danger: true, run: () => refund(x) },
  ]);

  // the refund sheet (src/components/RefundSheet.tsx) shows what goes back and asks why; doRefund does it
  const [refunding, setRefunding] = useState<any>(null);
  const closedWords = (n: any) => `${n} is from a closed day or month, so it can't be refunded. An administrator can reopen it on the Shifts page.`;
  const refund = (sale: any) => (locked(sale) ? toast(closedWords(sale.number), 'warn') : setRefunding(sale));
  // safer refunds (2026-11-18): over the limit, someone who isn't a manager needs a manager's PIN or password (checked on
  // this device, as at sign-in); the approver is kept on the sale and in the audit log
  const approvalWith = useManagerApproval();
  const approvalFor = () => approvalWith(Number(localDb.settings.refundApproveAbove ?? REFUND_APPROVE_ABOVE) || 0); // the sheet asks only when this refund gives back more than the limit
  // Nov 2026 audit item 6 (src/returns.ts): part of a sale comes back. A credit note of its own: the lines and money
  // given back (negative), stock back into the batches it came from; the sale itself is not changed.
  const doReturn = async (sale: any, why: any, approvedBy: any, picks: any) => {
    let ret: any = null, err = '';
    try {
      await update((d: any) => {
        const cur = d.sales.find((x: any) => x.id === sale.id);
        if (!cur || cur.status === 'refunded') { err = `${sale.number} was already refunded; nothing was changed`; return; }
        if (inClosedDay(cur, closedSet(d.dayCloses), dayOf)) { err = closedWords(cur.number); return; }
        const plan: any = planReturn(cur, returnsOf(cur, d.sales), picks, Number(d.settings.decimals ?? 0));
        if (!plan.ok) { err = plan.error; return; }
        const branch = cur.branchId || MAIN_BRANCH;
        ret = { id: uid(), number: numberFor(d, 'CN'), date: now(), branchId: branch, cashier: user.name, ...returnRecord(cur, plan, { reason: why, approvedBy }) };
        put(d, 'sales', ret);
        for (const i of ret.items) for (const a of stockParts(i)) move(d, { productId: a.productId, qty: -a.qty * unitScaleAt(d.products.find((x: any) => x.id === a.productId), cur.date), type: 'Refund', ref: ret.number, user: user.name, batchId: a.batchId, branchId: branch });
        audit(d, user, 'Return', `${ret.number} of ${cur.number}: ${ret.items.map((i: any) => `${-i.qty} × ${i.name}`).join(', ')} · ${fmt(-ret.total)} back${why ? ' · ' + why : ''}${approvedBy ? ' · approved by ' + approvedBy : ''}`, branch);
      });
    } catch (e: any) { return toast(`Nothing was returned: ${e.message}`, 'error'); }
    if (err) return toast(err, 'warn');
    setRefunding(null); setView(ret);
    toast(`${ret.number}: returned and put back into stock`);
    if (efrisOn(localDb.settings) && localDb.fiscal?.some((f: any) => f.id === sale.id && f.status === 'issued')) kickEfris(); // its credit note to URA
  };
  const doRefund = async (sale: any, why: any, approvedBy = null, picks = null) => {
    if (picks) return doReturn(sale, why, approvedBy, picks);
    // the sale as it is now (another device, or a second click, may have refunded or edited it since this list was
    // drawn): refunded once only, and what goes back to stock is what the sale holds now
    let already = false, partly = false, shut = false;
    try {
      await update((d: any) => {
        const cur = d.sales.find((x: any) => x.id === sale.id);
        if (!cur || cur.status === 'refunded') { already = true; return; }
        if (inClosedDay(cur, closedSet(d.dayCloses), dayOf)) { shut = true; return; }
        // stock audit (26 Nov 2026): part of it was returned since this was opened (on another device, say). Refunding the
        // whole sale now would put the returned stock back a second time: return what is left instead.
        if (returnsOf(cur, d.sales).length) { partly = true; return; }
        put(d, 'sales', { ...cur, status: 'refunded', refundedBy: user.name, refundedAt: now(), ...(why ? { refundReason: String(why).slice(0, 240) } : {}), ...(approvedBy ? { refundApprovedBy: approvedBy } : {}) });
        for (const i of cur.items) {
          // a kit line returns each of its medicines to the batches they came from (src/kits.ts)
          // a medicine whose unit of issue changed since the sale goes back in its new unit (src/packs.ts)
          for (const a of stockParts(i)) move(d, { productId: a.productId, qty: a.qty * unitScaleAt(d.products.find((x: any) => x.id === a.productId), cur.date), type: 'Refund', ref: cur.number, user: user.name, batchId: a.batchId, branchId: cur.branchId || MAIN_BRANCH });
        }
        audit(d, user, 'Refund', `${cur.number} · ${fmt(cur.total)}${why ? ' · ' + why : ''}${approvedBy ? ' · approved by ' + approvedBy : ''}`, cur.branchId || MAIN_BRANCH);
      });
    } catch (e: any) { return toast(`${sale.number} was NOT refunded: ${e.message}`, 'error'); }
    setView(null); setRefunding(null);
    if (shut) return toast(closedWords(sale.number), 'warn');
    if (already) return toast(`${sale.number} was already refunded; nothing was changed`, 'warn');
    if (partly) return toast(`Part of ${sale.number} was returned in the meantime; nothing was changed. Open it again to return what is left.`, 'warn');
    toast(`${sale.number} refunded and items returned to stock`);
    if (efrisOn(localDb.settings) && localDb.fiscal?.some((f: any) => f.id === sale.id && f.status === 'issued')) kickEfris(); // the credit note to URA (src/efrisqueue.tsx)
  };

  const branchName = (id: any) => db.branches.find((b: any) => b.id === (id || MAIN_BRANCH))?.name || '—';
  const exportRows = rows.map((s: any) => ({ receipt: s.number, date: s.date, branch: branchName(s.branchId), type: s.type || 'retail', customer: s.customerName, cashier: s.cashier, payment: payLabel(s), returnOf: s.returnOfNumber || '', momoRef: s.momo?.txid || '', items: s.items.length, discount: s.discount, tax: s.tax, total: s.total, paid: s.paid ?? s.total, status: s.status }));

  // C8: the receipt and its actions, beside the list on wide screens or as a pop-up
  const saleDetails = () => (
    <DetailsPane title={`Receipt ${view.number}`} onClose={() => setView(null)} wide={wide && dv === 'table' && tab === 'sales'}>
          <WhoChanged keyText={view.number} by={view.editedBy || view.refundedBy} at={view.edits?.at(-1)?.at || view.refundedAt} />
          <Receipt sale={view} />
          <EditHistory sale={view} />
          <div className="form-actions no-print">
            {canEditSale(view) && <button data-act="change" className="btn ghost" onClick={() => { setEditing(view); setView(null); }}><Pencil size={16} />Edit sale</button>}
            {view.imported && <small className="muted">Copied from {view.imported}</small>}
            {canRefund(view) && <button data-act="stop" className="btn danger" onClick={() => refund(view)}><Undo2 size={16} />{returnsOf(view, db.sales).length ? 'Return more' : 'Refund or return'}</button>}
            <ReceiptPdfButton sale={view} />
            <button data-act="plain" className="btn ghost act-invoice" onClick={() => { printSale(view, 'invoice'); }}><FileText size={16} />Invoice</button>
            <button data-act="view" className="btn primary" onClick={() => printReceiptNow(view)}><Printer size={16} />Print</button>
          </div>
    </DetailsPane>
  );

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Sales History</h1><div className="sub">{countOf(saleCount, 'sale')}{allSales ? ` · ${fmt(valid.reduce((a: any, s: any) => a + s.total, 0))}` : ' · your receipts from today'}{older.W && !from ? ` · this device keeps sales from ${showDate(older.W)}; choose an earlier "From" date for older ones` : olderNote(older) ? ' · ' + olderNote(older) : ''}</div></div>
        <div className="row gap">
          {db.branches.length > 1 && allSales && can('branches.view') && (
            <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
              <option value="all">All branches</option>
              {db.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {colsK.menu(<ViewSwitch value={dv} onChange={pickView} />, dv === 'table')}
          <SearchBox value={q} onChange={setQ} placeholder="Receipt, customer, medicine…" inputRef={searchRef} />
          <DateRange from={from} to={to} onChange={(r: any) => { setFrom(r.from); setTo(r.to); }} />
          {tab === 'sales' && <button data-act="plain" type="button" className={'btn ghost filters-btn' + (activeFilters ? ' on' : '')} aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}><SlidersHorizontal size={16} />Filters{activeFilters > 0 && <span className="badge-count">{activeFilters}</span>}</button>}
          {allSales && <ExportMenu>
          <button data-act="file" className="btn ghost tool-btn" title="Download as a spreadsheet (CSV)" onClick={() => downloadFile('sales.csv', toCSV(exportRows), 'text/csv')}><Download size={16} /><span className="tool-label">CSV</span></button>
          <PdfButton title="Sales history" subtitle={[from || to ? `${showDate(from) || 'start'} to ${showDate(to) || 'today'}` : 'All dates', q && `search "${q}"`, onlyEdited && 'edited sales only', `${saleCount} sales · ${fmt(valid.reduce((a: any, s: any) => a + s.total, 0))}`].filter(Boolean).join(' · ')}
            data={() => [{ head: ['Receipt', 'Date', 'Customer', 'Cashier', 'Payment', 'Status', 'Total'], numeric: [6],
              body: rows.map((s: any) => [s.number, showDateTime(s.date), s.customerName, s.cashier, payLabel(s), (s.returnOf ? `return of ${s.returnOfNumber}` : s.status) + (s.edits?.length ? ' (edited)' : ''), fmt(s.total)]),
              foot: ['', '', '', '', '', 'Total (excl. refunds)', fmt(valid.reduce((a: any, s: any) => a + s.total, 0))] }]} />
          </ExportMenu>}
        </div>
      </div>
      <SubViews value={tab} onChange={setTab} main="sales" mainLabel="All sales" views={[['drafts', 'Held sales', draftCount, PauseCircle]]} />
      {tab === 'drafts' && <DraftsList kind="sale" />}
      {tab === 'sales' && <>
      {can('pos.sell') && <PendingPayments syncCfg={syncCfg} fmt={fmt} />}
      <div className="report-filters" hidden={!showFilters}>
        <label>Cashier<select value={f.cashier} onChange={setFilter('cashier')}><option value="">All</option>{opts('cashier').map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Payment<select value={f.payment} onChange={setFilter('payment')}><option value="">All</option>{opts('payment').map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Customer<select value={f.customer} onChange={setFilter('customer')}><option value="">All</option>{opts('customerName').map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Status<select value={f.status} onChange={setFilter('status')}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      {dv === 'board' && <BoardView rows={sorted.rows} board={{ groups: [['paid', 'Paid', 'ok'], ['owing', 'Owing', 'warn'], ['refunded', 'Refunded', 'danger']], of: (x: any) => saleStatus(x)[1] }} card={saleCard} onOpen={setView} onMenu={saleMenu} />}
      {dv === 'gallery' && <GalleryView rows={sorted.rows} card={saleCard} onOpen={setView} onMenu={saleMenu} />}
      {dv !== 'table' && menu.node}
      {dv === 'table' && <div className={'list-and-details' + (view && wide ? ' with-details' : '')}><div className="card table-wrap">
        <table className="phone-rows">
          <thead hidden={!rows.length}><tr><th className="tick"><input {...lc.allProps} /></th>{shownCols.map((id: any) => ({
            number: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="number">Receipt</ColTh>, date: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="date">Date</ColTh>, branch: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="branch">Branch</ColTh>,
            customer: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="customer">Customer</ColTh>, phone: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="phone">Phone</ColTh>, payment: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="payment">Payment</ColTh>,
            status: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="status">Status</ColTh>, total: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="total" className="num">Total{cur && <small className="th-cur"> ({cur})</small>}</ColTh>, cashier: <ColTh key={id} cols={colsK} id={id} sort={sorted} k="cashier">Cashier</ColTh> }[id as 'number']))}<th aria-label="Actions" /></tr></thead>
          <tbody>
            <VirtualRows rows={page.rows} active={lc.active} render={(s: any, i: any) => { const rp = lc.rowProps(s, i, saleMenu); const cell: Record<string, any> = {
              number: <td key="number" className="row-title"><strong>{s.number}</strong> <small className="muted cap">{s.type || 'retail'}</small></td>,
              date: <td key="date" data-label="Date" className="nowrap" title={showDateTime(s.date)}>{friendlyWord(s.date) || showDate(s.date)}<br /><small className="muted">{showDateTime(s.date).slice(-5)}</small></td>,
              branch: <td key="branch" data-label="Branch">{branchName(s.branchId)}</td>,
              customer: <td key="customer" data-label="Customer">{s.customerName}</td>,
              phone: <td key="phone" data-label="Phone" className="muted">{phoneOf(s) || '—'}</td>,
              payment: <td key="payment" data-label="Payment"><PayChip name={payLabel(s)} />{s.momo?.txid ? <><br /><small className="muted">{s.momo.txid}</small></> : null}</td>,
              status: <td key="status" data-label="Status">{s.status === 'refunded' ? <span className="badge danger">refunded</span> : s.returnOf ? <span className="badge warn">return of {s.returnOfNumber}</span> : <span className="muted small status-plain">{s.status}</span>}{s.edits?.length > 0 && <><br /><button type="button" className="badge warn edited-badge" onClick={() => setView(s)} title="See what was changed and by whom"><History size={11} /> Edited{s.edits.length > 1 ? ` ×${s.edits.length}` : ''}</button></>}</td>,
              total: <td key="total" data-label="Total" className="num"><strong>{moneyCell(fmt(s.total), cur)}</strong></td>,
              cashier: <td key="cashier" data-label="Cashier">{s.cashier}</td>,
            }; return (
              <tr key={s.id} {...rp} {...swipe.props(s.id)} className={[(s.status === 'refunded' ? 'dim' : ''), (s.edits?.length ? 'edited-row' : ''), (view?.id === s.id && wide ? 'row-open' : ''), rp.className].filter(Boolean).join(' ')} title={s.edits?.length ? `Edited ${s.edits.length}× · last by ${s.editedBy || s.edits.at(-1).by}` : undefined}>
                <td className="tick"><input {...lc.tickProps(s, i)} /></td>
                {shownCols.map((id: any) => cell[id])}
                <td className="actions"><div className="row-acts">
                  <button data-act="view" className="btn sm ghost" onClick={() => setView(s)}><Eye size={14} />View</button>
                  <button data-act="view" className="btn sm ghost act-print" onClick={() => printSale(s, 'receipt')} title="Print the till receipt"><Printer size={14} />Receipt</button>
                  <button data-act="plain" className="btn sm ghost act-invoice" onClick={() => printSale(s, 'invoice')} title="Print a full-page invoice"><FileText size={14} />Invoice</button>
                  {canEditSale(s) && <button data-act="change" className="btn sm ghost act-edit" onClick={() => setEditing(s)}><Pencil size={14} />Edit</button>}
                  <button type="button" className="icon-btn sm row-more" title="More actions" aria-label="More actions" onClick={(e) => saleMenu(e, s)}><Ellipsis size={16} /></button>
                </div>
                {swipe.openId === s.id && <div className="swipe-acts">
                  <button data-act="view" type="button" className="btn sm" onClick={() => { swipe.close(); printSale(s, 'receipt'); }}><Printer size={14} />Print</button>
                  {canRefund(s) && <button data-act="stop" type="button" className="btn sm danger" onClick={() => { swipe.close(); refund(s); }}><Undo2 size={14} />Refund</button>}
                </div>}</td>
              </tr>
            ); }} />
            {!rows.length && (db.sales.length ? <Empty colSpan={shownCols.length + 2}>No sales match. Try another receipt number, customer, filter or date.</Empty> : <Empty colSpan={shownCols.length + 2} action={{ label: 'Open the POS', to: '/pos' }}>No sales yet. Every sale rung up at the POS appears here with its receipt, to reprint, refund or correct.</Empty>)}
          </tbody>
          {rows.length > 0 && allSales && <tfoot><tr className="total-row"><td colSpan={Math.max(1, shownCols.indexOf('total') + 1)}>Total (excl. refunds) · {countOf(saleCount, 'sale')}</td>{colsK.has('total') && <td className="num">{fmt(valid.reduce((a: any, s: any) => a + s.total, 0))}</td>}<td colSpan={Math.max(1, colsK.shown.length - shownCols.indexOf('total'))} /></tr></tfoot>}
        </table>
        {menu.node}
        {page.footer}
      </div>
      {view && wide && saleDetails()}
      </div>}
      <BulkBar count={lc.ticked.size} onClear={lc.clear} actions={[
        { label: 'Print receipts', Icon: Printer, run: () => { for (const x of lc.tickedRows) printSale(x, 'receipt'); } },
        { label: 'Export', Icon: Download, run: () => downloadFile('sales.csv', toCSV(exportRows.filter((r: any) => lc.tickedRows.some((x: any) => x.number === r.receipt))), 'text/csv') },
      ]} />
      </>}
      {printNode}
      {editing && <SaleEditor sale={editing} onClose={() => setEditing(null)} />}
      {refunding && <RefundSheet sale={refunding} returns={returnsOf(refunding, db.sales)} decimals={Number(db.settings.decimals ?? 0)} fmt={fmt} batches={db.batches} onCancel={() => setRefunding(null)} approval={approvalFor()} onConfirm={(why: any, by: any, picks: any) => doRefund(refunding, why, by, picks)} />}
      {view && !(wide && dv === 'table' && tab === 'sales') && saleDetails()}
    </div>
  );
}

/** Admin, manager or pharmacist: correct a past sale. Stock is returned to / taken from the right batches. */
function SaleEditor({ sale, onClose }: any) {
  const { db, products, fmt, update, user, batchesOf } = useStore();
  const methods = db.settings.paymentMethods?.length ? db.settings.paymentMethods : DEFAULT_PAYMENT_METHODS;
  // loyalty points and a voucher the sale took (src/loyalty.ts) stay off it when it is corrected
  const reward = rewardOf(sale);
  const rate = sale.tax > 0 && sale.subtotal - (sale.discount || 0) - reward > 0 ? sale.tax / (sale.subtotal - (sale.discount || 0) - reward) : 0;
  const [f, setF] = useState(() => ({ customerId: sale.customerId || 'walk-in', payment: sale.payment, discount: sale.discount || 0, paid: sale.paid ?? sale.total, reason: '', items: sale.items.map((i: any) => ({ ...i })) }));
  const [q, setQ] = useState('');
  const br = sale.branchId || MAIN_BRANCH;
  // the same money rules as the till (src/money.ts): each line rounds to the currency's precision, tax rounds once
  const money = Number(db.settings.decimals ?? 0);
  const subtotal = cartSubtotal(f.items, money);
  const disc = Math.max(0, Math.min(round(Number(f.discount) || 0, money), subtotal));
  // a sale made with per-item VAT (src/tax.ts) is re-taxed line by line at the rate it was sold at; an older sale
  // keeps its one rate, worked out from what it charged
  const perItem = Array.isArray(sale.taxBreakdown);
  const vat = perItem ? saleTax(f.items.map((i: any) => ({ ...i, taxCategory: i.taxCategory || categoryOf(products.find((p: any) => p.id === i.id), db.settings) })), { discount: disc + Math.min(reward, subtotal - disc), standardRate: sale.taxRate, decimals: money }) : null;
  const rw = Math.min(reward, subtotal - disc);
  const tax = vat ? vat.tax : taxOf(subtotal - disc - rw, rate * 100, { decimals: money });
  const total = round(subtotal - disc - rw + tax, money);
  const ptype = methods.find((m: any) => m.name === f.payment)?.type || (f.payment === 'Credit' ? 'credit' : 'cash');
  const setItem = (k: any, patch: any) => setF((x) => ({ ...x, items: x.items.map((i: any, n: any) => (n === k ? { ...i, ...patch } : i)) }));
  const matches = q.trim() ? products.filter((p: any) => p.stock > 0 && `${p.name} ${p.generic} ${p.barcode}`.toLowerCase().includes(q.toLowerCase()) && !f.items.some((i: any) => i.id === p.id)).slice(0, 8) : [];
  const recordOnly = !!sale.imported; // copied from another system: correct the record, today's stock is not touched
  const save = async (e: any) => {
    e.preventDefault();
    if (!f.items.some((i: any) => Number(i.qty) > 0)) return toast('A sale needs at least one item. To cancel the whole sale, refund it.', 'warn');
    if (!f.reason.trim()) return toast('Say why the sale is being changed', 'warn');
    // a medicine counted in another unit since this sale (Change unit of issue): its old quantities can't be moved
    // line by line; refund the sale and sell it again instead
    const changed = recordOnly ? null : sale.items.find((i: any) => stockParts(i).some((a: any) => unitChangedSince(db.products.find((x: any) => x.id === a.productId), sale.date)));
    if (changed) return toast(`${changed.name} has been counted in another unit since this sale. Refund the sale and sell it again instead of editing it.`, 'warn');
    if (!recordOnly) for (const i of f.items) {
      const o = sale.items.find((x: any) => x.id === i.id);
      const extra = Number(i.qty) - (o?.qty || 0);
      const have = batchesOf(i.id, br).reduce((a: any, b: any) => a + Math.max(b.qty, 0), 0);
      if (extra > have) return toast(`Only ${have} more ${i.name} in stock`, 'error');
    }
    const customer = db.customers.find((c: any) => c.id === f.customerId);
    // the stock moves below are worked out from the sale as it was opened: if it was refunded or changed since (on
    // another device, say), nothing is saved and the editor asks for the sale to be opened again
    let stale = false;
    try { await update((d: any) => {
      const cur = d.sales.find((x: any) => x.id === sale.id);
      // a part returned since (a return is a record of its own: the sale's updatedAt doesn't change) is stale too, or the
      // stock it gave back would be given back again when a line is reduced (stock audit, 26 Nov 2026)
      if (!cur || cur.status === 'refunded' || (cur.updatedAt || '') !== (sale.updatedAt || '') || returnsOf(cur, d.sales).length) { stale = true; return; }
      const old = new Map<any, any>(sale.items.map((i: any) => [i.id, i]));
      const items = [];
      for (const it of f.items) {
        const o = old.get(it.id);
        const q0 = o?.qty || 0, q1 = it.kit && o ? q0 : Math.max(0, Math.round(Number(it.qty) || 0)); // a kit's count is not changed here
        let alloc = (o?.alloc || []).map((a: any) => ({ ...a }));
        if (recordOnly) { /* history only */ } else if (q1 > q0) {
          for (const a of allocate(batchesOf(it.id, br), q1 - q0)) {
            move(d, { productId: it.id, qty: -a.qty, type: 'Sale edit', ref: sale.number, user: user.name, batchId: a.batchId, branchId: br });
            const same = alloc.find((x: any) => x.batchId === a.batchId);
            if (same) same.qty += a.qty; else alloc.push({ batchId: a.batchId, qty: a.qty, batch: a.batch, expiry: a.expiry });
          }
        } else if (q1 < q0) {
          let back = q0 - q1;
          if (!alloc.length) { move(d, { productId: it.id, qty: back, type: 'Sale edit', ref: sale.number, user: user.name, batchId: null, branchId: br }); back = 0; }
          for (const a of [...alloc].reverse()) {
            if (back <= 0) break;
            const take = Math.min(a.qty, back);
            move(d, { productId: it.id, qty: take, type: 'Sale edit', ref: sale.number, user: user.name, batchId: a.batchId, branchId: br });
            a.qty -= take; back -= take;
          }
          alloc = alloc.filter((a: any) => a.qty > 0);
        }
        if (q1 > 0) items.push({ ...it, qty: q1, price: Number(it.price) || 0, alloc });
        old.delete(it.id);
      }
      if (!recordOnly) for (const o of old.values()) { // removed lines: everything back to stock
        for (const a of stockParts(o)) move(d, { productId: a.productId, qty: a.qty, type: 'Sale edit', ref: sale.number, user: user.name, batchId: a.batchId, branchId: br });
      }
      const paid = ptype === 'credit' ? Math.min(Number(f.paid) || 0, total) : total;
      if (vat) { const byId = new Map<any, any>(f.items.map((i: any, k: any) => [i.id, vat.lines[k]])); for (const i of items) Object.assign(i, { taxCategory: byId.get(i.id)?.taxCategory, tax: byId.get(i.id)?.tax || 0 }); }
      put(d, 'sales', { ...sale, items, subtotal, discount: disc, tax, ...(vat ? { taxBreakdown: vat.breakdown } : {}), total, payment: f.payment, paid, tendered: ptype === 'cash' ? Math.max(sale.tendered || 0, total) : paid,
        customerId: f.customerId, customerName: customer?.name || 'Walk-in Customer', editedBy: user.name, editedAt: now(),
        edits: [...(sale.edits || []), { at: now(), by: user.name, role: user.role, reason: f.reason.trim(), recordOnly, before: saleSnapshot(sale), after: saleSnapshot({ items, total, payment: f.payment, discount: disc, customerName: customer?.name || 'Walk-in Customer', paid }) }] });
      audit(d, user, 'Sale edited', `${sale.number}: ${fmt(sale.total)} → ${fmt(total)} (${f.reason.trim()})`, br);
    }); } catch (err: any) { return toast(`${sale.number} was NOT changed: ${err.message}`, 'error'); }
    if (stale) { onClose(); return toast(`${sale.number} was refunded or changed since it was opened; nothing was saved. Open it again to edit it.`, 'warn'); }
    toast(recordOnly ? `${sale.number} corrected (record only)` : `${sale.number} updated; stock adjusted`);
    onClose();
  };
  return (
    <Modal title={`Edit sale ${sale.number}`} onClose={onClose} wide>
      <form onSubmit={save} className="stack">
        <div className="form-grid">
          <label className="field"><span>Customer</span><select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}>{db.customers.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>Payment</span><select value={f.payment} onChange={(e) => setF({ ...f, payment: e.target.value })}>{[...new Set<any>([...methods.map((m: any) => m.name), sale.payment])].map((m) => <option key={m}>{m}</option>)}</select></label>
        </div>
        <table className="lines">
          <thead><tr><th>Medicine</th><th>Qty</th><th>Unit price</th><th className="num">Line total</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {f.items.map((i: any, k: any) => (
              <tr key={i.id}>
                <td>{i.name}{i.kit && <><br /><small className="muted">KIT · {kitContents(i)}</small></>}</td>
                <td><input type="number" min="0" value={i.qty} disabled={!!i.kit} title={i.kit ? 'A kit\'s count can\'t be changed here: remove the line (its medicines go back to stock) or refund the sale' : undefined} onChange={(e) => setItem(k, { qty: e.target.value })} /></td>
                <td><input type="number" min="0" step="any" value={i.price} onChange={(e) => setItem(k, { price: e.target.value })} /></td>
                <td className="num">{fmt(lineTotal(i, money))}</td>
                <td><button type="button" className="icon-btn" title="Remove" onClick={() => setF({ ...f, items: f.items.filter((_: any, n: any) => n !== k) })}><Trash2 size={15} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="picker">
          <SearchBox value={q} onChange={setQ} placeholder="Add a medicine to this sale…" />
          {matches.length > 0 && <div className="picker-list">{matches.map((p: any) => <button type="button" key={p.id} onClick={() => { setF({ ...f, items: [...f.items, { id: p.id, name: p.name, price: p.price, cost: p.cost, qty: 1, alloc: [] }] }); setQ(''); }}><Plus size={13} /> {p.name} <small className="muted">{p.stock} in stock · {fmt(p.price)}</small></button>)}</div>}
        </div>
        <div className="form-grid">
          <label className="field"><span>Discount</span><input type="number" min="0" step="any" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></label>
          {ptype === 'credit' && <label className="field"><span>Amount paid (rest on credit)</span><input type="number" min="0" step="any" value={f.paid} onChange={(e) => setF({ ...f, paid: e.target.value })} /></label>}
          <label className="field full"><span>Reason for the change (kept in the audit log)</span><input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. wrong quantity entered, price correction" /></label>
        </div>
        <div className="totals"><div className="row between"><span className="muted">Was</span><span className="num">{fmt(sale.total)}</span></div><div className="row between grand"><span>New total</span><span className="num">{fmt(total)}</span></div></div>
        {recordOnly && <div className="notice small">This sale was copied from {sale.imported}. Changes correct the record only; stock is not moved.</div>}
        {sale.edits?.length > 0 && <details className="small"><summary className="muted">Earlier changes ({sale.edits.length})</summary><EditHistory sale={sale} bare /></details>}
        <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={onClose}>Cancel</button><button data-act="go" className="btn primary">Save changes</button></div>
      </form>
    </Modal>
  );
}

/** What a sale looked like, for the edit history */
export const saleSnapshot = (s: any) => ({
  total: Number(s.total) || 0, payment: s.payment || '', discount: Number(s.discount) || 0, customer: s.customerName || '',
  items: (s.items || []).map((i: any) => `${i.qty}× ${i.name} @ ${i.price}`).join(', '),
});

/** Who changed a sale, when, why, and what it was before and after */
export function EditHistory({ sale, bare }: any) {
  const { fmt } = useStore();
  const edits = sale.edits || [];
  if (!edits.length) return null;
  const rows = edits.map((x: any, n: any) => {
    const before = x.before || (x.oldTotal != null ? { total: x.oldTotal } : null);
    const after = x.after || edits[n + 1]?.before || (x.newTotal != null ? { total: x.newTotal } : n === edits.length - 1 ? saleSnapshot(sale) : null);
    return { ...x, before, after };
  }).reverse();
  const diff = (b: any, a: any, k: any) => b && a && b[k] !== undefined && a[k] !== undefined && String(b[k]) !== String(a[k]);
  const body = (
    <ol className="edit-history">
      {rows.map((x: any, n: any) => (
        <li key={n}>
          <div className="row between gap wrap"><strong>{x.by || 'Unknown'}{x.role ? <small className="muted cap"> · {x.role}</small> : null}</strong><small className="muted">{showDateTime(x.at)}</small></div>
          {x.reason && <div className="small">Reason: {x.reason}</div>}
          {x.recordOnly && <div className="small muted">Record only (stock not moved)</div>}
          <table className="small edit-diff"><tbody>
            <tr><th>Total</th><td>{x.before ? fmt(x.before.total) : '—'}</td><td>→</td><td className={diff(x.before, x.after, 'total') ? 'changed' : ''}>{x.after ? fmt(x.after.total) : '—'}</td></tr>
            {(x.before?.items || x.after?.items) && <tr><th>Items</th><td>{x.before?.items || '—'}</td><td>→</td><td className={diff(x.before, x.after, 'items') ? 'changed' : ''}>{x.after?.items || '—'}</td></tr>}
            {diff(x.before, x.after, 'payment') && <tr><th>Payment</th><td>{x.before.payment}</td><td>→</td><td className="changed">{x.after.payment}</td></tr>}
            {diff(x.before, x.after, 'customer') && <tr><th>Customer</th><td>{x.before.customer}</td><td>→</td><td className="changed">{x.after.customer}</td></tr>}
            {diff(x.before, x.after, 'discount') && <tr><th>Discount</th><td>{fmt(x.before.discount)}</td><td>→</td><td className="changed">{fmt(x.after.discount)}</td></tr>}
          </tbody></table>
        </li>
      ))}
    </ol>
  );
  return bare ? body : <div className="card edit-card no-print"><h4><History size={15} /> Edit history ({edits.length})</h4>{body}</div>;
}

/** A plain-text receipt for sending to the customer on WhatsApp or SMS */
export function receiptText(sale: any, s: any, fmt: any, fiscal = null) {
  const L = [];
  L.push(`*${s.name || 'Pharmacy'}*`);
  if (s.address) L.push(s.address);
  if (s.phone) L.push('Tel: ' + s.phone);
  L.push(`Receipt ${sale.number} · ${showDateTime(sale.date)}`);
  if (sale.customerName && sale.customerName !== 'Walk-in Customer') L.push('Customer: ' + sale.customerName);
  L.push('--------------------------------');
  for (const i of sale.items) { L.push(`${i.qty} × ${i.name} — ${fmt(i.qty * i.price)}${lineMark(sale, i) ? ' ' + lineMark(sale, i) : ''}`); if (i.kit) L.push('  ' + kitContents(i)); }
  L.push('--------------------------------');
  if (sale.discount > 0 || sale.rewards) L.push(`Subtotal: ${fmt(sale.subtotal)}`);
  if (sale.discount > 0) L.push(`Discount: -${fmt(sale.discount)}`);
  for (const [l, v] of rewardLines(sale)) L.push(`${l}: -${fmt(v)}`);
  for (const [k, v] of receiptVatRows(sale, fmt)) L.push(`${k}: ${v}`);
  L.push(`*TOTAL: ${fmt(sale.total)}*`);
  L.push(sale.returnOf ? `Return of ${sale.returnOfNumber} · paid back (${payLabel(sale)}): ${fmt(-(sale.paid ?? sale.total))}` : `Paid (${payLabel(sale)}): ${fmt(sale.paid ?? sale.total)}`);
  if (sale.insurance) L.push(`${sale.insurance.insurer} (${sale.insurance.scheme}, member ${sale.insurance.memberNo}): ${fmt(billed(sale))}`);
  if (unpaid(sale) > 0.005) L.push(`Balance: ${fmt(unpaid(sale))}`);
  if (pointsLine(sale)) L.push(pointsLine(sale));
  if (fiscal) { L.push(''); L.push('URA EFRIS e-receipt'); for (const l of fiscalText(fiscal)) L.push(l); }
  L.push('');
  L.push(s.receiptFooter || 'Thank you. Get well soon!');
  return L.join('\n');
}
