// Home Deliveries (1.56, src/homedelivery.ts): what is to go out, who is taking it, and what is still to be paid.
import '../styles/branches.css';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bike, Plus, PackageCheck, Undo2, Banknote, MessageCircle, Send, Phone } from 'lucide-react';
import { useStore, customerBalance, put, audit, uid, now, today, dayOf, normalizePhone } from '../store.tsx';
import { Modal, FilterChips, SearchBox, Stat } from '../ui.tsx';
import { MoneyInput } from '../forms.tsx';
import { ask, askText, toast } from '../feedback.tsx';
import { openShiftOf } from '../shiftstart.ts';
import { whatsappLink } from '../cloud.ts';
import { showDateTime } from '../showdate.ts';
import { STATUS, deliveriesOn, deliveryOf, deliveryProblem, deliveryTotals, isOpenDelivery, feeOwed, saleOwed, feeId, payId, riderText } from '../homedelivery.ts';

export default function Deliveries() {
  const { db, update, user, branchId, fmt, can } = useStore();
  const location = useLocation();
  const [show, setShow] = useState('open'), [q, setQ] = useState('');
  const [form, setForm] = useState<any>(null), [send, setSend] = useState<any>(null), [fee, setFee] = useState<any>(null);
  const here = (r: any) => (r.branchId || 'main') === branchId;
  const all = useMemo(() => db.homeDeliveries.filter(here), [db.homeDeliveries, branchId]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = deliveryTotals(all), ql = q.trim().toLowerCase();
  const rows = all.filter((r: any) => (show === 'all' || (show === 'open' ? isOpenDelivery(r) : show === 'owed' ? feeOwed(r) + saleOwed(r) > 0 : r.status === STATUS.done)) && (!ql || `${r.customerName} ${r.phone} ${r.address} ${r.rider} ${r.saleNumber}`.toLowerCase().includes(ql)));
  const sent = useMemo(() => new Set(db.homeDeliveries.filter((r: any) => r.status !== STATUS.back).map((r: any) => r.saleId)), [db.homeDeliveries]);
  const receipts = useMemo(() => db.sales.filter((s: any) => here(s) && !s.returnOf && s.status !== 'refunded' && !sent.has(s.id)), [db.sales, sent, branchId]); // eslint-disable-line react-hooks/exhaustive-deps
  const riders = useMemo(() => { const m = new Map<string, string>(); for (const r of db.homeDeliveries) if (r.rider && !m.has(r.rider)) m.set(r.rider, r.riderPhone || ''); return m; }, [db.homeDeliveries]);
  const start = (sale: any) => { const c = db.customers.find((x: any) => x.id === sale?.customerId && x.id !== 'walk-in'); setForm({ sale, find: '', name: c?.name || '', phone: c?.phone || '', address: c?.address || '', rider: '', riderPhone: '', fee: '', note: '' }); };
  useEffect(() => { const id = location.state?.saleId, s = id && db.sales.find((x: any) => x.id === id); if (s) start(s); }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!deliveriesOn(db.settings)) return <div className="page"><div className="card empty-card"><p className="muted">Home deliveries are off. An administrator switches them on in Settings.</p></div></div>;

  /** one saved, audited step on the delivery as it is now; `ok` says whether it may still happen */
  const step = async (r: any, patch: any, what: string, ok: (x: any) => boolean, more?: (d: any, x: any) => void) => {
    try {
      await update((d: any) => {
        const x = d.homeDeliveries.find((y: any) => y.id === r.id);
        if (!x || !ok(x)) throw new Error('it was changed on another device');
        more?.(d, x);
        put(d, 'homeDeliveries', { ...x, ...patch });
        audit(d, user, 'Home delivery', `${r.saleNumber}, ${r.customerName || r.phone}: ${what}`, branchId);
      });
      return true;
    } catch (e: any) { toast('Not saved: ' + e.message, 'error'); return false; }
  };
  const create = async (e: any) => {
    e.preventDefault();
    if (!form.sale) return toast('Choose the receipt to deliver', 'warn');
    const wrong = deliveryProblem(form); if (wrong) return toast(wrong, 'warn');
    try {
      await update((d: any) => {
        if (d.homeDeliveries.some((x: any) => x.saleId === form.sale.id && x.status !== STATUS.back)) throw new Error('this receipt already has a delivery');
        const r = put(d, 'homeDeliveries', deliveryOf(form.sale, form, { id: uid(), user, branchId, at: now() }));
        audit(d, user, 'Home delivery', `${r.saleNumber} to ${r.address}${r.fee ? `, fee ${fmt(r.fee)}` : ''}`, branchId);
      });
    } catch (err: any) { return toast('Not saved: ' + err.message, 'error'); }
    toast('Delivery saved'); setForm(null); setShow('open');
  };
  const goOut = async (e: any) => {
    e.preventDefault();
    if (!send.rider.trim()) return toast('Say who is taking it', 'warn');
    const rider = send.rider.trim(), riderPhone = send.riderPhone.trim();
    if (await step(send.r, { status: STATUS.out, rider, riderPhone, sentAt: now() }, `sent with ${rider}`, (x) => x.status === STATUS.wait)) { toast(`On the way with ${rider}`); setSend(null); }
  };
  const done = async (r: any) => {
    if (!(await ask({ title: 'Was it delivered?', message: `${r.saleNumber} to ${r.customerName || r.phone}, ${r.address}${feeOwed(r) + saleOwed(r) > 0 ? `\n\nStill to be paid: ${fmt(feeOwed(r) + saleOwed(r))}. Record that money when the rider brings it.` : ''}`, confirmText: 'Delivered' }))) return;
    if (await step(r, { status: STATUS.done, doneAt: now(), doneBy: user.name }, 'delivered', (x) => x.status === STATUS.out)) toast('Delivered');
  };
  const cameBack = async (r: any) => {
    const why = await askText({ title: 'It came back?', message: 'Say why, e.g. "nobody home". The sale stays as it is: refund it in Sales History if the client no longer wants it, or make a new delivery.', confirmText: 'It came back', minLength: 3 });
    if (why != null && (await step(r, { status: STATUS.back, doneAt: now(), doneBy: user.name, why }, `came back: ${why}`, (x) => isOpenDelivery(x)))) toast('Marked as came back');
  };
  const shift = openShiftOf(db, user, branchId);
  const takeFee = async (to: string) => {
    const r = fee;
    if (to === 'drawer' && !shift) return toast('Start your shift first, so the cash counts in your drawer', 'warn');
    const words = to === 'drawer' ? 'paid in cash into the drawer' : to === 'momo' ? 'paid by Mobile Money' : 'kept by the rider';
    if (await step(r, { feeTo: to, feeBy: user.name, feeAt: now() }, `fee ${fmt(r.fee)} ${words}`, (x) => !x.feeTo,
      (d) => { if (to === 'drawer') put(d, 'cashMoves', { id: feeId(r), date: now(), branchId, shiftId: shift.id, user: user.name, kind: 'in', amount: feeOwed(r), reason: 'Delivery fee', note: r.saleNumber || '' }); })) { toast(`Fee ${words}`); setFee(null); }
  };
  const takeDebt = async (r: any) => {
    const amount = Math.min(saleOwed(r), Math.max(0, customerBalance(db, r.customerId))); // they may have paid at the counter since
    if (!(amount > 0.5)) { if (await step(r, { collectedAt: now(), collectedBy: user.name }, 'already paid at the pharmacy', (x) => !x.collectedAt)) toast(`${r.customerName} has already paid: nothing was added`); return; }
    if (!(await ask({ title: `Did you receive ${fmt(amount)}?`, message: `Cash for ${r.saleNumber} from ${r.customerName}. It is recorded as their payment and added to Cash at hand.`, confirmText: `Yes, record ${fmt(amount)}` }))) return;
    if (await step(r, { collectedAt: now(), collectedBy: user.name }, `${fmt(amount)} received for the medicine`, (x) => !x.collectedAt,
      (d) => put(d, 'payments', { id: payId(r), date: today(), amount, method: 'Cash', bankId: 'cash-drawer', kind: 'customer', partyId: r.customerId, by: user.name, branchId, note: `Home delivery ${r.saleNumber}` }))) toast(`${fmt(amount)} recorded`);
  };
  const found = form && !form.sale ? receipts.filter((s: any) => { const f = form.find.trim().toLowerCase(); return f ? `${s.number} ${s.customerName || ''}`.toLowerCase().includes(f) : dayOf(s.date) === today(); }).slice(0, 8) : [];
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="page stack">
      <div className="page-head"><div><h1>Home Deliveries</h1><div className="sub">Medicine taken to the customer</div></div>
        <button data-act="go" className="btn primary" onClick={() => start(null)}><Plus size={16} />New delivery</button></div>
      <div className="stats">
        <Stat label="To send" value={totals.waiting} icon={PackageCheck} tone="amber" /><Stat label="On the way" value={totals.out} icon={Bike} tone="teal" />
        <Stat label="Still to be paid" value={fmt(totals.toCollect)} icon={Banknote} tone="violet" />
      </div>
      <div className="card">
        <div className="row gap wrap"><FilterChips value={show} onChange={setShow} options={[['open', 'Open'], ['owed', 'Not paid'], ['done', 'Delivered'], ['all', 'All']]} /><SearchBox value={q} onChange={setQ} placeholder="Name, phone, place or rider" /></div>
        {rows.slice(0, 200).map((r: any) => { const mf = feeOwed(r), ms = saleOwed(r), wa = normalizePhone(r.riderPhone || ''); return (
          <div className="hd-row" key={r.id} data-delivery={r.saleNumber}>
            <span className="grow"><strong>{r.customerName || 'Customer'}</strong> · {r.saleNumber} <span className={'badge ' + (r.status === STATUS.done ? 'ok' : r.status === STATUS.back ? 'danger' : 'warn')}>{r.status}</span><br />{r.address}<br />
              <small className="muted">{showDateTime(r.date)} · {r.phone}{r.rider ? ` · ${r.rider}` : ''}{r.note ? ` · ${r.note}` : ''}{r.why ? ` · ${r.why}` : ''}</small><br />
              {ms > 0 && <span className="text-warn">Medicine {fmt(ms)} not paid. </span>}{mf > 0 && <span className="text-warn">Fee {fmt(mf)} not paid.</span>}{!ms && !mf && r.status !== STATUS.back && <span className="text-ok">Paid{r.feeTo === 'rider' ? ' (the rider kept the fee)' : ''}</span>}</span>
            <span className="row gap wrap">
              <a className="btn sm ghost" data-act="plain" href={'tel:' + String(r.phone).replace(/[^\d+]/g, '')} aria-label={`Call ${r.customerName || 'the customer'}`}><Phone size={14} />Call</a>
              {r.status === STATUS.wait && <button data-act="send" className="btn sm primary" onClick={() => setSend({ r, rider: r.rider || '', riderPhone: r.riderPhone || '' })}><Send size={14} />Send out</button>}
              {r.status === STATUS.out && wa.length >= 12 && <a data-act="send" className="btn sm ghost" target="_blank" rel="noreferrer" href={whatsappLink(wa, riderText(r, db.settings.name, fmt))}><MessageCircle size={14} />Text the rider</a>}
              {r.status === STATUS.out && <button data-act="go" className="btn sm primary" onClick={() => done(r)}><PackageCheck size={14} />Delivered</button>}
              {ms > 0 && (can('customers') || can('finance')) && <button data-act="money" className="btn sm" onClick={() => takeDebt(r)}><Banknote size={14} />Medicine paid</button>}
              {mf > 0 && <button data-act="money" className="btn sm" onClick={() => setFee(r)}><Banknote size={14} />Fee paid</button>}
              {isOpenDelivery(r) && <button data-act="change" className="btn sm ghost" onClick={() => cameBack(r)}><Undo2 size={14} />Came back</button>}
            </span>
          </div>); })}
        {!rows.length && <p className="muted">{show === 'open' ? 'Nothing to deliver. After a sale press Deliver, or New delivery here.' : 'Nothing here.'}</p>}
      </div>
      {form && <Modal title={<><Bike size={18} /> New delivery</>} onClose={() => setForm(null)}>
        {!form.sale ? <div className="picker"><SearchBox value={form.find} onChange={(v: any) => setForm({ ...form, find: v })} placeholder="Receipt number or client" />
          <div className="picker-list">{found.map((s: any) => <button key={s.id} type="button" onClick={() => start(s)}>{s.number} · {fmt(s.total)} <small className="muted">{s.customerName || 'Walk-in'} · {showDateTime(s.date)}</small></button>)}{!found.length && <p className="muted small">No receipt found. Sell it at the till first.</p>}</div></div>
        : <form onSubmit={create}>
          <p><strong>{form.sale.number}</strong> · {fmt(form.sale.total)}</p>
          <div className="form-grid">
            <label className="field"><span>Client</span><input value={form.name} onChange={set('name')} /></label>
            <label className="field"><span>Phone</span><input inputMode="tel" value={form.phone} onChange={set('phone')} /></label>
            <label className="field full"><span>Where to</span><textarea rows={2} value={form.address} onChange={set('address')} placeholder="Street, building, nearest landmark" /></label>
            <label className="field"><span>Delivery fee</span><MoneyInput value={form.fee} onChange={(v: any) => setForm({ ...form, fee: v })} aria-label="Delivery fee" /></label>
            <label className="field"><span>Note</span><input value={form.note} onChange={set('note')} /></label>
          </div>
          <p className="muted small">The fee is separate from the receipt. Don&apos;t also add it to the sale.</p>
          <div className="form-actions"><button type="button" data-act="plain" className="btn ghost" onClick={() => setForm(null)}>Cancel</button><button data-act="go" className="btn primary">Save delivery</button></div>
        </form>}
      </Modal>}
      {send && <Modal title={`Send out ${send.r.saleNumber}`} onClose={() => setSend(null)}><form onSubmit={goOut}>
        <div className="form-grid">
          <label className="field"><span>Rider</span><input autoFocus list="hd-riders" value={send.rider} onChange={(e) => setSend({ ...send, rider: e.target.value, riderPhone: riders.get(e.target.value) || send.riderPhone })} /></label>
          <label className="field"><span>Rider&apos;s phone</span><input inputMode="tel" value={send.riderPhone} onChange={(e) => setSend({ ...send, riderPhone: e.target.value })} /></label>
        </div><datalist id="hd-riders">{[...riders.keys()].map((n) => <option key={n} value={n} />)}</datalist>
        <div className="form-actions"><button type="button" data-act="plain" className="btn ghost" onClick={() => setSend(null)}>Cancel</button><button data-act="send" className="btn primary">On the way</button></div></form></Modal>}
      {fee && <Modal title={`Fee ${fmt(fee.fee)}: who has it?`} onClose={() => setFee(null)}>
        <div className="stack">
          <button type="button" data-act="money" className="btn" onClick={() => takeFee('drawer')}>Cash, into my drawer</button>
          <button type="button" data-act="money" className="btn" onClick={() => takeFee('momo')}>Mobile Money</button>
          <button type="button" data-act="plain" className="btn ghost" onClick={() => takeFee('rider')}>The rider keeps it</button>
          <p className="muted small">Cash is added to your shift as a pay-in. Mobile Money is only noted here, so add it to the account yourself if you keep one.</p>
        </div></Modal>}
    </div>
  );
}
