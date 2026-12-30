// Loyalty points and vouchers (29 Nov 2026, src/loyalty.ts): the pharmacy's points rules (Settings & payment
// methods) and its vouchers (Loyalty vouchers). The till takes both off a sale; this page sets them up.
import { useMemo, useState } from 'react';
import { Gift, Ticket, Copy, Ban, Plus } from 'lucide-react';
import { useStore, put, audit, uid, now, today, customerPoints } from '../store.tsx';
import { loyaltyOf, voucherCode, voucherState, LOYALTY_DEFAULTS } from '../loyalty.ts';
import { MoneyInput } from '../forms.tsx';
import { DateInput } from '../fields.tsx';
import { toast, ask } from '../feedback.tsx';
import { Empty, FilterChips } from '../ui.tsx';
import { showDate } from '../showdate.ts';

const plusDays = (n: any) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const STATE_LABEL = { active: 'Active', used: 'Used', expired: 'Expired', cancelled: 'Cancelled' };

export default function Loyalty() {
  const { db, update, saveSettings, user, branchId, can, fmt } = useStore();
  const cfg = loyaltyOf(db.settings);
  const [rules, setRules] = useState<any>({ on: cfg.on, spend: cfg.spend, worth: cfg.worth, minRedeem: cfg.minRedeem });
  const [form, setForm] = useState<any>({ value: '', expiry: plusDays(90), customerId: '', note: '', count: 1 });
  const [show, setShow] = useState('active');
  const day = today();
  const vouchers = useMemo(() => (db.vouchers || []).filter((v: any) => !v.deleted).sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), [db.vouchers]);
  const shown = vouchers.filter((v: any) => show === 'all' || voucherState(v, day) === show);
  const clients = useMemo(() => db.customers.filter((c: any) => c.id !== 'walk-in').sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))), [db.customers]);
  const nameOf = (id: any) => db.customers.find((c: any) => c.id === id)?.name || '';
  const top = useMemo(() => (cfg.on ? clients.map((c: any) => [c, customerPoints(db, c.id)]).filter(([, p]: any) => p > 0).sort((a: any, b: any) => b[1] - a[1]).slice(0, 10) : []), [clients, db, cfg.on]);

  const saveRules = async (e: any) => {
    e.preventDefault();
    const n = (v: any, d: any) => (Number(v) > 0 ? Number(v) : d);
    const loyalty = { on: !!rules.on, spend: n(rules.spend, LOYALTY_DEFAULTS.spend), worth: n(rules.worth, LOYALTY_DEFAULTS.worth), minRedeem: Math.max(1, Math.floor(n(rules.minRedeem, 1))) };
    try {
      await saveSettings({ ...db.settings, loyalty });
      await update((d: any) => audit(d, user, 'Settings changed', `loyalty: ${loyalty.on ? `on, 1 point per ${loyalty.spend}, worth ${loyalty.worth}, from ${loyalty.minRedeem} points` : 'off'}`, branchId));
      toast('Loyalty points saved for every device');
    } catch (err: any) { toast(err.message, 'error'); }
  };

  const [issuing, setIssuing] = useState(false); // the voucher form opens from its button
  const issue = async (e: any) => {
    e.preventDefault();
    const value = Number(form.value) || 0;
    const count = Math.min(50, Math.max(1, Math.floor(Number(form.count) || 1)));
    if (!(value > 0)) return toast('Enter what the voucher is worth', 'warn');
    if (form.expiry && form.expiry < day) return toast('The expiry date is in the past', 'warn');
    const taken = new Set<any>(vouchers.map((v: any) => v.code));
    const made: any[] = [];
    while (made.length < count) { const code = voucherCode(); if (!taken.has(code)) { taken.add(code); made.push(code); } }
    const at = now();
    try {
      await update((d: any) => {
        for (const code of made) put(d, 'vouchers', { id: uid(), code, value, expiry: form.expiry || '', ...(form.customerId ? { customerId: form.customerId, customerName: nameOf(form.customerId) } : {}), note: form.note.trim(), createdAt: at, createdBy: user.name, branchId });
        audit(d, user, 'Vouchers issued', `${made.length} × ${fmt(value)}${form.expiry ? `, until ${form.expiry}` : ''}: ${made.join(', ')}`, branchId);
      });
      toast(made.length === 1 ? `Voucher ${made[0]} issued` : `${made.length} vouchers issued`, 'success');
      setForm((f: any) => ({ ...f, value: '', note: '', count: 1 }));
      setShow('active'); setIssuing(false);
    } catch (err: any) { toast('The vouchers were not saved: ' + err.message, 'error'); }
  };

  const cancel = async (v: any) => {
    if (!(await ask({ title: `Cancel voucher ${v.code}?`, message: `It can no longer be used at the till (${fmt(v.value)}).`, confirmText: 'Cancel voucher', danger: true }))) return;
    try { await update((d: any) => { put(d, 'vouchers', { ...v, cancelled: true, cancelledAt: now(), cancelledBy: user.name }); audit(d, user, 'Voucher cancelled', `${v.code}, ${fmt(v.value)}`, branchId); }); }
    catch (err: any) { toast(err.message, 'error'); }
  };
  const copy = (v: any) => { navigator.clipboard?.writeText(v.code).then(() => toast(`${v.code} copied`), () => toast(v.code, 'info')); };

  return (
    <div className="page loyalty-page">
      <div className="page-head"><div><h1>Loyalty & Vouchers</h1><div className="sub">Points and vouchers used at the till</div></div>
        {can('vouchers') && <button data-act="go" type="button" className="btn primary" aria-expanded={issuing} onClick={() => setIssuing((x) => !x)}><Ticket size={16} />Issue vouchers</button>}
      </div>

      {can('settings.manage') && (
        <form className="card" onSubmit={saveRules}>
          <h3><Gift size={18} />Loyalty points</h3>
          <div className="form-grid">
            <label className="field check full"><input type="checkbox" checked={!!rules.on} onChange={(e) => setRules({ ...rules, on: e.target.checked })} /><span>Registered clients earn points on what they pay and can spend them at the till</span></label>
            <label className="field"><span>Shillings spent for 1 point</span><MoneyInput aria-label="Shillings spent for 1 point" value={rules.spend} onChange={(v: any) => setRules({ ...rules, spend: v })} /></label>
            <label className="field"><span>What 1 point is worth off a sale</span><MoneyInput aria-label="What 1 point is worth" value={rules.worth} onChange={(v: any) => setRules({ ...rules, worth: v })} /></label>
            <label className="field"><span>Fewest points a client can spend</span><input type="number" min="1" step="1" value={rules.minRedeem} onChange={(e) => setRules({ ...rules, minRedeem: e.target.value })} /></label>
          </div>
          <p className="muted small">With these rates a client paying {fmt(100000)} earns {Math.floor(100000 / (Number(rules.spend) || LOYALTY_DEFAULTS.spend))} points, worth {fmt(Math.floor(100000 / (Number(rules.spend) || LOYALTY_DEFAULTS.spend)) * (Number(rules.worth) || 0))} off a later sale. Walk-in sales earn nothing. A refund takes back the points the sale earned and gives back any it spent.</p>
          <div className="form-actions"><button data-act="go" className="btn primary">Save</button></div>
        </form>
      )}

      {cfg.on && top.length > 0 && (
        <div className="card">
          <h3><Gift size={18} />Clients with the most points</h3>
          <table className="table"><thead><tr><th>Client</th><th className="num">Points</th><th className="num">Worth</th></tr></thead>
            <tbody>{top.map(([c, p]: any) => <tr key={c.id}><td>{c.name}</td><td className="num">{p.toLocaleString()}</td><td className="num">{fmt(p * cfg.worth)}</td></tr>)}</tbody></table>
        </div>
      )}

      {can('vouchers') && issuing && (
        <form className="card" onSubmit={issue}>
          <h3><Ticket size={18} />Issue vouchers</h3>
          <div className="form-grid">
            <label className="field"><span>Worth</span><MoneyInput aria-label="Voucher worth" value={form.value} onChange={(v: any) => setForm({ ...form, value: v })} /></label>
            <label className="field"><span>Valid until</span><DateInput aria-label="Valid until" min={day} value={form.expiry} onChange={(v: any) => setForm({ ...form, expiry: v })} /></label>
            <label className="field"><span>For one client only (optional)</span>
              <select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
                <option value="">Anyone with the code</option>
                {clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
            <label className="field"><span>How many</span><input type="number" min="1" max="50" step="1" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></label>
            <label className="field full"><span>Note (why it was given)</span><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. December promotion" /></label>
          </div>
          <p className="muted small">Each voucher gets its own code and is used once, on one sale. If the sale is smaller than the voucher, the rest is not kept.</p>
          <div className="form-actions"><button data-act="go" className="btn primary"><Plus size={16} />Issue</button></div>
        </form>
      )}

      <div className="card">
        <div className="row between wrap gap"><h3><Ticket size={18} />Vouchers</h3>
          <FilterChips value={show} onChange={setShow} options={[['active', 'Active'], ['used', 'Used'], ['expired', 'Expired'], ['cancelled', 'Cancelled'], ['all', 'All']]} /></div>
        <div className="table-wrap">
          <table className="table voucher-table">
            <thead hidden={!shown.length}><tr><th>Code</th><th className="num">Worth</th><th>Valid until</th><th>Client</th><th>Status</th><th>Note</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {shown.map((v: any) => {
                const st = voucherState(v, day);
                return (
                  <tr key={v.id} data-code={v.code}>
                    <td><code>{v.code}</code></td>
                    <td className="num">{fmt(v.value)}</td>
                    <td>{v.expiry ? showDate(v.expiry) : 'No end'}</td>
                    <td>{v.customerId ? v.customerName || nameOf(v.customerId) : 'Anyone'}</td>
                    <td><span className={'pill ' + (st === 'active' ? 'ok' : st === 'used' ? '' : 'warn')}>{STATE_LABEL[st]}</span>{st === 'used' && v.usedNumber ? <small className="muted"> {v.usedNumber}</small> : null}</td>
                    <td>{v.note || ''}</td>
                    <td className="row gap">
                      <button type="button" className="icon-btn" title={`Copy ${v.code}`} aria-label={`Copy ${v.code}`} onClick={() => copy(v)}><Copy size={15} /></button>
                      {st === 'active' && can('vouchers') && <button type="button" className="icon-btn" title={`Cancel ${v.code}`} aria-label={`Cancel ${v.code}`} onClick={() => cancel(v)}><Ban size={15} /></button>}
                    </td>
                  </tr>
                );
              })}
              {!shown.length && <Empty colSpan={7}>{vouchers.length ? 'No vouchers here' : 'No vouchers yet. Vouchers you create show here until they are used.'}</Empty>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
