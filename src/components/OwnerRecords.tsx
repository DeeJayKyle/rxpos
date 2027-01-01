// Owner console (1.59): everything done in it, each pharmacy's share of the daily requests, the copies kept before an
// erase or import, and what each pharmacy paid, with receipts (worker/ownerlog.ts, ownerbackup.ts, ownerpayments.ts)
import { useState, useEffect, useCallback } from 'react';
import { History, Archive, Receipt, FileDown, Ban, Undo2, MessageCircle } from 'lucide-react';
import { Empty, Modal, Stat } from '../ui.tsx';
import { toast, ask, askText } from '../feedback.tsx';
import { showDate, showDateTime } from '../showdate.ts';
import { whatsappLink } from '../cloud.ts';
import { DateInput } from '../fields.tsx';
import { today } from '../store.tsx';
import { nextPaidUntil, PLAN_PERIODS } from '../plan.ts';
import { paymentReceipt } from '../ownerreceipt.ts';

const money = (p: any) => `${p.currency} ${Number(p.amount).toLocaleString('en-US')}`;

/** Everything done in the console, newest first; of one pharmacy when it is given */
export function OwnerLog({ api, tenant = '' }: any) {
  const [rows, setRows] = useState<any>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<any>(null);
  const load = useCallback((before = '') => api(`/log?tenant=${encodeURIComponent(tenant)}&before=${encodeURIComponent(before)}`)
    .then((j: any) => { setRows((r: any) => (before ? [...(r || []), ...j.rows] : j.rows)); setMore(j.more); }).catch((e: any) => { toast(e.message, 'error'); setRows((r: any) => r || []); }), [tenant]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  if (!rows) return <div className="skeleton" />;
  return (
    <div className="card owner-rows">
      <h3><History size={17} />Done in this console</h3>
      <p className="muted small">What the pharmacies' own staff do is in each pharmacy's audit log, not here.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>When</th>{!tenant && <th>Pharmacy</th>}<th>What</th><th>Signed in with</th></tr></thead>
        <tbody>
          {rows.map((r: any) => (
            <tr key={r.id}>
              <td><small>{showDateTime(r.at)}</small></td>
              {!tenant && <td>{r.name || ''}</td>}
              <td><strong>{r.action}</strong>{r.n > 1 && ` (${r.n.toLocaleString()} records)`}{r.details && <><br /><small className="muted">{r.details}</small></>}
                {r.before && <> <button data-act="view" type="button" className="link-btn" onClick={() => setOpen(r)}>How it was</button></>}</td>
              <td><small>{r.via || ''}{r.ip && <><br /><span className="muted">{r.ip}</span></>}</small></td>
            </tr>
          ))}
          {!rows.length && <Empty colSpan={tenant ? 3 : 4}>Nothing yet. What you do here is listed from now on.</Empty>}
        </tbody>
      </table></div>
      {more && <div className="form-actions"><button data-act="view" type="button" className="btn ghost" onClick={() => load(rows.at(-1).at)}>Show older</button></div>}
      {open && <Modal title={`${open.details}, as it was`} onClose={() => setOpen(null)}><pre className="keybox">{pretty(open.before)}</pre></Modal>}
    </div>
  );
}
const pretty = (s: string) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };

const KIND: Record<string, string> = { sync: 'Keeping devices up to date', live: 'Live connection', files: 'Files and pictures', ai: 'AI', 'sign-in': 'Signing in', other: 'Everything else' };
/** About how much of the cloud's daily allowance each pharmacy uses */
export function OwnerUsage({ api, tenants }: any) {
  const [u, setU] = useState<any>(null);
  const [day, setDay] = useState('');
  useEffect(() => { api('/usage').then((j: any) => { setU(j); setDay(j.today); }).catch((e: any) => { toast(e.message, 'error'); setU({ rows: [], limit: 100000, today: today() }); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!u) return <div className="skeleton" />;
  const days = [...new Set<string>([u.today, ...u.rows.map((r: any) => r.day)])].sort().reverse();
  const rows = u.rows.filter((r: any) => r.day === day);
  const sum = (list: any[]) => list.reduce((a, r) => a + r.n, 0), total = sum(rows), pct = (n: number) => Math.round((n / u.limit) * 1000) / 10;
  const nameOf = (id: string) => (id === '' ? 'Not signed in (sign-in pages, checks and this console)' : tenants?.find((t: any) => t.id === id)?.name || `${id} (deleted)`);
  const list = [...new Set<string>(rows.map((r: any) => r.tenant))].map((id) => ({ id, mine: rows.filter((r: any) => r.tenant === id) })).map((x) => ({ ...x, n: sum(x.mine) })).sort((a, b) => b.n - a.n);
  return (
    <>
      <div className="stats">
        <Stat label="Requests that day, about" value={total.toLocaleString()} tone="teal" />
        <Stat label="Of the free plan's day" value={pct(total) + '%'} sub={`${u.limit.toLocaleString()} a day, shared by everyone`} tone={pct(total) >= 80 ? 'red' : pct(total) >= 50 ? 'amber' : 'violet'} />
      </div>
      <div className="card owner-rows">
        <div className="row between gap wrap"><h3>Cloud use by pharmacy</h3>
          <label className="field"><span>Day</span><select value={day} onChange={(e) => setDay(e.target.value)}>{days.map((d) => <option key={d} value={d}>{d === u.today ? `Today (${showDate(d)})` : showDate(d)}</option>)}</select></label></div>
        <p className="muted small">One request in ten is counted, so these are close, not exact. The cloud's day starts at 3 am in Uganda.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Pharmacy</th><th className="num">Requests</th><th className="num">Of the day's allowance</th><th>Mostly for</th></tr></thead>
          <tbody>
            {list.map((x) => { const top = [...x.mine].sort((a: any, b: any) => b.n - a.n)[0]; return (
              <tr key={x.id}><td>{nameOf(x.id)}</td><td className="num" data-label="Requests">{x.n.toLocaleString()}</td><td className="num" data-label="Of the day's allowance">{pct(x.n)}%</td><td data-label="Mostly for"><small>{KIND[top.kind] || top.kind}</small></td></tr>); })}
            {!list.length && <Empty colSpan={4}>Nothing counted on this day.</Empty>}
          </tbody>
        </table></div>
      </div>
    </>
  );
}

/** Makes a copy of a pharmacy, page by page, and gives its id. Throws when it can't: then nothing may be erased. */
export async function makeCopy(api: any, id: string, reason: string, onProgress: (text: string) => void) {
  let b: any = null;
  do {
    try { b = await api(`/tenants/${id}/backup`, b ? { id: b.id } : { reason }); } catch (e: any) {
      // a shop hub keeps no copies: it goes on without one only when told to
      if (b || !/no file storage/.test(e.message)) throw e;
      if (await ask({ title: 'Go on without a copy?', message: 'This hub can\'t keep a copy of the pharmacy, so this can\'t be undone. Cancel and use Data → Export all if you have not kept one.', confirmText: 'Go on without a copy', danger: true })) return '';
      throw new Error('Stopped. Nothing was changed.', { cause: e });
    }
    onProgress(`Making a copy first: ${b.records.toLocaleString()} records…`);
  } while (!b.done);
  return b.id as string;
}

/** The copies kept, and putting one back */
export function OwnerCopies({ api, tenant = '', onChanged }: any) {
  const [list, setList] = useState<any>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api('/backups?tenant=' + encodeURIComponent(tenant)).then((j: any) => setList(j.backups)).catch((e: any) => { toast(e.message, 'error'); setList((l: any) => l || []); }), [tenant]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const putBack = async (b: any) => {
    const typed: any = await askText({ title: `Put this copy of ${b.name} back?`, confirmText: 'Put back',
      message: `${b.records.toLocaleString()} records from ${showDateTime(b.at)}. ${b.here ? 'Records erased or changed since then go back to how they were, staff accounts and stock movements too. Records added since then stay. A copy of how it is now is made first.' : 'The pharmacy comes back suspended, without its Mobile Money, SMS and EFRIS keys and its chat attachments. Switch it on when you are ready.'} Type "${b.tenant}" to confirm.` });
    if (!typed) return;
    setBusy(b.id);
    try {
      if (typed.trim() !== b.tenant) throw new Error(`That is not "${b.tenant}". Nothing was changed.`);
      if (b.here) await makeCopy(api, b.tenant, 'restore', () => {});
      const run = crypto.randomUUID();
      let part = 0, written = 0, r: any;
      do { r = await api(`/backups/${b.id}/restore`, { confirm: b.tenant, part, run }); written += r.written; part += 1; } while (!r.done);
      toast(`${written.toLocaleString()} records put back`); onChanged?.();
    } catch (e: any) { toast(e.message, 'error'); } finally { setBusy(''); load(); }
  };
  if (!list) return <div className="skeleton" />;
  return (
    <div className="card owner-rows">
      <h3><Archive size={17} />Copies</h3>
      <p className="muted small">Made by itself before data is erased, imported or deleted here. Kept 90 days; of a deleted pharmacy 30 days. Chat attachments are not in them.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Made</th>{!tenant && <th>Pharmacy</th>}<th>Why</th><th className="num">Records</th><th>Kept until</th><th aria-label="Actions" /></tr></thead>
        <tbody>
          {list.map((b: any) => (
            <tr key={b.id}><td><small>{showDateTime(b.at)}</small></td>{!tenant && <td>{b.name}{!b.here && <> <span className="badge danger">deleted</span></>}</td>}<td>{b.reason}</td><td className="num" data-label="Records">{b.records.toLocaleString()}</td><td data-label="Kept until"><small>{showDate(b.until)}</small></td>
              <td className="actions"><button data-act="change" type="button" className="btn sm ghost" disabled={!!busy} onClick={() => putBack(b)}><Undo2 size={14} />{busy === b.id ? 'Putting back…' : 'Put back'}</button></td></tr>
          ))}
          {!list.length && <Empty colSpan={tenant ? 5 : 6}>No copies yet.</Empty>}
        </tbody>
      </table></div>
    </div>
  );
}

const METHODS = ['Cash', 'Bank', 'MTN MoMo', 'Airtel Money', 'Cheque', 'Other'];
/** What a pharmacy paid for RxPOS: a payment recorded, its receipt, and the whole history */
export function OwnerPayments({ api, t, onChanged }: any) {
  const [list, setList] = useState<any>(null);
  const [add, setAdd] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const path = `/tenants/${t.id}/payments`;
  const load = useCallback(() => api(path).then((j: any) => setList(j.payments)).catch((e: any) => { toast(e.message, 'error'); setList((l: any) => l || []); }), [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const plan = t.plan || {}, until = nextPaidUntil(plan.paidUntil || '', plan.period || 'year', today());
  const start = () => setAdd({ id: crypto.randomUUID(), amount: plan.price || '', currency: plan.currency || 'UGX', method: 'Cash', date: today(), txid: '', note: '', extend: true });
  const save = async (e: any) => {
    e.preventDefault(); setBusy(true);
    try { const j = await api(path, add); toast(`Payment recorded: receipt ${j.payment.receipt}`); setAdd(null); await load(); onChanged(); }
    catch (err: any) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  const cancel = async (p: any) => {
    const reason: any = await askText({ title: `Cancel receipt ${p.receipt}?`, message: `${money(p)} on ${showDate(p.date)}. It stays in the list as cancelled.${p.paidUntil && p.paidUntil === plan.paidUntil ? ` The paid-until date goes back to ${p.paidFrom ? showDate(p.paidFrom) : 'not set'}.` : ''} Why?`, confirmText: 'Cancel the payment', danger: true });
    if (!reason?.trim()) return;
    try { await api(`${path}/${p.id}/void`, { reason }); toast('Payment cancelled'); await load(); onChanged(); } catch (e: any) { toast(e.message, 'error'); }
  };
  const words = (p: any) => `RxPOS receipt ${p.receipt}\n${t.name}\n${money(p)}, ${p.method}, ${showDate(p.date)}${p.txid ? `\nReference: ${p.txid}` : ''}${p.paidUntil ? `\nPaid until ${showDate(p.paidUntil)}` : ''}\nThank you.`;
  const phone = String(plan.contactPhone || '').replace(/\D/g, '').replace(/^0/, '256');
  const paid = (list || []).filter((p: any) => p.status === 'PAID'), sums = paid.reduce((m: any, p: any) => ({ ...m, [p.currency]: (m[p.currency] || 0) + p.amount }), {});
  return (
    <div className="card owner-rows">
      <div className="row between gap wrap"><h3><Receipt size={17} />Payments for RxPOS</h3><button data-act="money" type="button" className="btn primary" onClick={start}>Record a payment</button></div>
      {!list ? <div className="skeleton" /> : (
        <>
          <p className="muted small">{paid.length ? `${paid.length} ${paid.length === 1 ? 'payment' : 'payments'}, ${Object.entries(sums).map(([c, n]: any) => `${c} ${n.toLocaleString('en-US')}`).join(' and ')} in all.` : 'Payments the pharmacy makes itself with Mobile Money are listed here too.'}</p>
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Receipt</th><th className="num">Amount</th><th>How</th><th>Paid until</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {list.map((p: any) => (
                <tr key={p.id} className={p.status === 'PAID' ? '' : 'dim'}>
                  <td><small>{showDate(p.date)}</small></td>
                  <td>{p.status === 'PAID' || p.status === 'CANCELLED' ? p.receipt : ''}{p.status !== 'PAID' && <> <span className="badge">{({ PENDING: 'waiting', FAILED: 'did not go through', EXPIRED: 'did not go through', CANCELLED: 'cancelled' } as any)[p.status] || p.status}</span></>}{(p.note || p.reason) && <><br /><small className="muted">{[p.note, p.reason].filter(Boolean).join('. ')}</small></>}</td>
                  <td className="num">{money(p)}</td><td>{p.method}{p.txid && <><br /><small className="muted">{p.txid}</small></>}</td><td data-label={p.paidUntil ? 'Paid until' : undefined}>{p.paidUntil ? showDate(p.paidUntil) : ''}</td>
                  <td className="actions">{p.status === 'PAID' && <>
                    <button data-act="file" type="button" className="btn sm ghost" title="Receipt as PDF" aria-label={`Receipt ${p.receipt} as PDF`} onClick={() => paymentReceipt(p, t).catch((e: any) => toast(e.message, 'error'))}><FileDown size={14} /></button>
                    {phone && <a data-act="send" className="btn sm ghost" title="Send on WhatsApp" aria-label={`Send receipt ${p.receipt} on WhatsApp`} target="_blank" rel="noreferrer" href={whatsappLink(phone, words(p))}><MessageCircle size={14} /></a>}
                    {p.byOwner && <button data-act="stop" type="button" className="btn sm danger" title="Cancel this payment" aria-label={`Cancel receipt ${p.receipt}`} onClick={() => cancel(p)}><Ban size={14} /></button>}</>}</td>
                </tr>
              ))}
              {!list.length && <Empty colSpan={6}>No payments yet.</Empty>}
            </tbody>
          </table></div>
        </>
      )}
      {add && (
        <Modal title={`Payment from ${t.name}`} onClose={() => setAdd(null)}>
          <form onSubmit={save}>
            <div className="form-grid">
              <label className="field"><span>Amount ({add.currency})</span><input type="number" min={1} step={1} required autoFocus value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} /></label>
              <label className="field"><span>How it was paid</span><select value={add.method} onChange={(e) => setAdd({ ...add, method: e.target.value })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
              <label className="field"><span>Date paid</span><DateInput value={add.date} max={today()} required onChange={(v: any) => setAdd({ ...add, date: v })} /></label>
              <label className="field"><span>Transaction or slip number</span><input value={add.txid} onChange={(e) => setAdd({ ...add, txid: e.target.value })} /></label>
              <label className="field full"><span>Note</span><input value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} /></label>
              <label className="field check full"><input type="checkbox" checked={add.extend} onChange={(e) => setAdd({ ...add, extend: e.target.checked })} /><span>Move the plan on by {PLAN_PERIODS.find(([k]) => k === (plan.period || 'year'))?.[1]}, to {showDate(until)}</span></label>
            </div>
            <div className="form-actions"><button data-act="plain" type="button" className="btn ghost" onClick={() => setAdd(null)}>Cancel</button><button data-act="money" className="btn primary" disabled={busy}>Record payment</button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
