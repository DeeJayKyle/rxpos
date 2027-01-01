// Settings → Plan & renewals (23 Dec 2026): what the pharmacy pays for RxPOS, and "Renew with MTN MoMo / Airtel Money":
// the phone is asked to pay, and once the network says it was paid the plan moves on by itself (worker/billing.ts).
// A plan only ever reminds; nothing locks (src/plan.ts).
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { useStore, localDate } from '../store.tsx';
import { billingRenew, billingStatus, billingView, guessNetwork } from '../cloud.ts';
import { normalizePhone } from '../pharmacyrules.ts';
import { planLine, PLAN_PERIODS } from '../plan.ts';
import { showDate, showDateTime } from '../showdate.ts';

const NET: Record<string, string> = { mtn: 'MTN MoMo', airtel: 'Airtel Money' };
const STATUS: Record<string, [string, string]> = { PENDING: ['Waiting for approval', 'warn'], PAID: ['Paid', 'ok'], FAILED: ['Not paid', 'danger'], EXPIRED: ['No answer', ''] };
export default function PlanCard() {
  const { syncCfg, db } = useStore();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState(db.settings.phone || '');
  const [network, setNetwork] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<any>(null); // the invoice the phone is asked to pay
  const load = useCallback(() => billingView(syncCfg).then((r) => { setD(r); setError(''); return r; }).catch((e) => setError(e.message)), [syncCfg?.url, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load().then((r: any) => { const w = r?.invoices?.find((i: any) => i.status === 'PENDING'); if (w) setWaiting(w); }); }, [load]);
  const look = useCallback(async (id: string) => {
    const r = await billingStatus(syncCfg, id);
    setD((x: any) => (x ? { ...x, plan: r.plan, invoices: x.invoices.some((i: any) => i.id === id) ? x.invoices.map((i: any) => (i.id === id ? r.invoice : i)) : [r.invoice, ...x.invoices] } : x));
    setWaiting(r.invoice);
    return r.invoice;
  }, [syncCfg?.url, syncCfg?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // ask again every 5 seconds for 5 minutes; after that the cloud goes on by itself
    if (waiting?.status !== 'PENDING') return undefined;
    const started = Date.now();
    const t = setInterval(() => { if (Date.now() - started > 300000) clearInterval(t); else look(waiting.id).catch(() => {}); }, 5000);
    return () => clearInterval(t);
  }, [waiting?.id, waiting?.status, look]);
  const on = Object.entries(d?.networks || {}).filter(([, v]) => v).map(([k]) => k);
  const guess = normalizePhone(phone) ? guessNetwork(normalizePhone(phone)) : '';
  const net = network || (guess && on.includes(guess) ? guess : on[0] || '');
  const renew = async (e: any) => {
    e.preventDefault(); setBusy(true); setError('');
    try { setWaiting((await billingRenew(syncCfg, net, phone)).invoice); load(); } catch (x: any) { setError(x.message); load(); }
    setBusy(false);
  };
  const plan = d?.plan, price = plan?.price > 0 ? `${plan.currency} ${plan.price.toLocaleString('en-US')} ${PLAN_PERIODS.find(([k]) => k === plan.period)?.[1] || ''}` : '';
  return (
    <div className="card" data-testid="plan-card">
      <h3><CalendarClock size={18} />Plan and renewals</h3>
      {!d && !error && <p className="muted"><Loader2 size={14} className="spin" /> Loading…</p>}
      {plan && <p><strong>{plan.name || 'RxPOS'}</strong>{price ? ` · ${price}` : ''}{plan.paidUntil ? <> · paid until <strong>{showDate(plan.paidUntil)}</strong></> : ''}<br /><small className="muted">{planLine(plan, localDate())}</small></p>}
      {waiting && (
        <div className={'notice ' + (waiting.status === 'PAID' ? 'ok' : waiting.status === 'PENDING' ? 'info-notice' : 'warn')} role="status">
          {waiting.status === 'PENDING' && <><Loader2 size={16} className="spin" /> <span>{NET[waiting.provider]} is asking {waiting.phone} to pay {waiting.currency} {Number(waiting.amount).toLocaleString('en-US')}. Enter the PIN on that phone. <button data-act="change" type="button" className="btn sm" onClick={() => look(waiting.id).catch((e) => setError(e.message))}><RefreshCw size={14} />Check now</button></span></>}
          {waiting.status === 'PAID' && <span>Paid, thank you. Your plan now runs until <strong>{showDate(waiting.paidUntil)}</strong>.</span>}
          {['FAILED', 'EXPIRED'].includes(waiting.status) && <span>The payment did not go through{waiting.reason ? `: ${waiting.reason}` : ''}. Nothing was charged for it; you can try again.</span>}
        </div>
      )}
      {error && <div className="notice warn" role="alert">{error}</div>}
      {plan?.price > 0 && on.length > 0 && waiting?.status !== 'PENDING' && (
        <form className="row gap wrap" onSubmit={renew}>
          <label className="field"><span>Number that pays</span><input inputMode="tel" required placeholder="0772 123456" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          <label className="field"><span>Network</span><select value={net} onChange={(e) => setNetwork(e.target.value)}>{on.map((k) => <option key={k} value={k}>{NET[k]}</option>)}</select></label>
          <button data-act="go" className="btn primary" disabled={busy}><Smartphone size={16} />{busy ? 'Sending…' : `Renew plan with ${NET[net]}`}</button>
        </form>
      )}
      {d && !(plan?.price > 0 && on.length) && <p className="muted small">To renew, contact your RxPOS provider{plan?.contactPhone ? ` on ${plan.contactPhone}` : ''}. Paying here is not switched on for this pharmacy yet.</p>}
      {d?.invoices?.length > 0 && (
        <div className="table-wrap"><table><thead><tr><th>Date</th><th>Amount</th><th>Paid with</th><th>Status</th><th>Paid until</th></tr></thead>
          <tbody>{d.invoices.map((i: any) => <tr key={i.id}><td>{showDateTime(i.createdAt)}</td><td>{i.currency} {Number(i.amount).toLocaleString('en-US')}</td><td>{i.provider === 'owner' ? `${i.method}${i.receipt ? `, receipt ${i.receipt}` : ''}` : `${NET[i.provider]} ${i.phone}`}</td><td><span className={'badge ' + (STATUS[i.status]?.[1] || '')}>{STATUS[i.status]?.[0] || i.status}</span></td><td>{i.paidUntil ? showDate(i.paidUntil) : ''}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
