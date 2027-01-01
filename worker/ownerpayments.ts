// What each pharmacy paid for RxPOS, in the owner console (1.59): payments it made itself with Mobile Money
// (worker/billing.ts) and the ones the owner records here (cash, bank, a transfer). One table, subscription_invoices,
// so the pharmacy's own page lists both. A recorded payment gets the next receipt number and may move the paid-until
// date on, in one transaction; it is never edited, only cancelled with a reason.
//   GET  /api/owner/tenants/<id>/payments                 → { payments }
//   POST /api/owner/tenants/<id>/payments { id, amount, currency, method, date, note, extend }
//   POST /api/owner/tenants/<id>/payments/<pid>/void { reason, paidUntil }
import { cleanPlan, nextPaidUntil } from '../src/plan.ts';

export const METHODS = ['Cash', 'Bank', 'MTN MoMo', 'Airtel Money', 'Cheque', 'Other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const eatToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
export const paymentView = (r: any) => ({ id: r.id, receipt: r.provider === 'owner' ? r.ref : 'RXM-' + String(r.id).slice(0, 8).toUpperCase(), byOwner: r.provider === 'owner',
  method: r.provider === 'owner' ? r.method || 'Other' : r.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo', phone: r.phone || '', amount: r.amount, currency: r.currency || 'UGX', plan: r.plan_name || '', period: r.period || '',
  status: r.status, reason: r.reason || '', txid: r.txid || '', note: r.note || '', date: new Date((r.paid_at || r.created_at) + 3 * 3600e3).toISOString().slice(0, 10), paidFrom: r.paid_from || '', paidUntil: r.paid_until || '' });

export async function listPayments(db: any, tenant: string) {
  const { results } = await db.prepare('SELECT * FROM subscription_invoices WHERE tenant = ?1 ORDER BY COALESCE(paid_at, created_at) DESC, created_at DESC LIMIT 200').bind(tenant).all();
  return { payments: results.map(paymentView) };
}

export async function recordPayment(db: any, t: any, body: any) {
  const id = /^[A-Za-z0-9-]{16,40}$/.test(String(body.id || '')) ? String(body.id) : crypto.randomUUID();
  const amount = Math.round(Number(body.amount));
  if (!(amount > 0) || amount > 1e12) throw fail(400, 'Enter the amount paid.');
  const method = METHODS.includes(body.method) ? body.method : 'Other';
  const date = DAY.test(String(body.date || '')) ? String(body.date) : eatToday();
  if (date > eatToday()) throw fail(400, 'The payment date is in the future.');
  const paidAt = Date.parse(date + 'T09:00:00Z'), now = Date.now();
  for (let i = 0; i < 5; i++) {
    const old = (await db.prepare('SELECT plan FROM tenants WHERE id = ?1').bind(t.id).first())?.plan ?? null;
    let plan; try { plan = cleanPlan(JSON.parse(old || '{}')); } catch { plan = cleanPlan({}); }
    const currency = /^[A-Z]{3}$/.test(String(body.currency || '')) ? body.currency : plan.currency;
    const until = body.extend === false ? '' : nextPaidUntil(plan.paidUntil, plan.period, eatToday());
    const next = until ? JSON.stringify({ ...plan, name: plan.name === 'Free trial' ? 'RxPOS' : plan.name, paidUntil: until }) : old;
    // the same payment sent twice (a lost reply) is one payment: its id is the browser's. The plan moves only with it.
    await db.batch([
      db.prepare(`INSERT INTO subscription_invoices (id, tenant, provider, ref, amount, currency, plan_name, period, status, by_name, created_at, updated_at, checked_at, paid_from, paid_until, paid_at, applied_at, method, note, txid)
        SELECT ?1, ?2, 'owner', 'RX-' || printf('%06d', COALESCE((SELECT MAX(CAST(substr(ref, 4) AS INTEGER)) FROM subscription_invoices WHERE provider = 'owner'), 0) + 1), ?3, ?4, ?5, ?6, 'PAID', 'RxPOS', ?7, ?7, ?7, ?8, ?9, ?10, ?7, ?11, ?12, ?13
        WHERE EXISTS (SELECT 1 FROM tenants WHERE id = ?2 AND plan IS ?14) AND NOT EXISTS (SELECT 1 FROM subscription_invoices WHERE id = ?1)`)
        .bind(id, t.id, amount, currency, plan.name, plan.period, now, until ? plan.paidUntil || '' : '', until, paidAt, method, String(body.note || '').slice(0, 200), String(body.txid || '').slice(0, 80), old),
      db.prepare('UPDATE tenants SET plan = ?2 WHERE id = ?1 AND plan IS ?3 AND EXISTS (SELECT 1 FROM subscription_invoices WHERE id = ?4 AND created_at = ?5)').bind(t.id, next, old, id, now),
    ]);
    const made = await db.prepare('SELECT * FROM subscription_invoices WHERE id = ?1').bind(id).first();
    if (made && made.tenant !== t.id) throw fail(409, 'That payment belongs to another pharmacy.');
    if (made) return paymentView(made);
  }
  throw fail(409, 'The plan was changed at the same moment. Try again.');
}

export async function voidPayment(db: any, t: any, pid: string, body: any) {
  const reason = String(body.reason || '').trim().slice(0, 200);
  if (!reason) throw fail(400, 'Say why this payment is cancelled.');
  const r = await db.prepare('SELECT * FROM subscription_invoices WHERE id = ?1 AND tenant = ?2').bind(pid, t.id).first();
  if (!r) throw fail(404, 'No such payment.');
  if (r.provider !== 'owner') throw fail(400, 'This one was confirmed by the network. Refund it there, then correct the paid-until date in the plan.');
  if (r.status === 'PAID') {
    const old = (await db.prepare('SELECT plan FROM tenants WHERE id = ?1').bind(t.id).first())?.plan ?? null;
    let plan: any = {}; try { plan = JSON.parse(old || '{}'); } catch { /* no plan */ }
    // the date goes back only when this payment is what set it; a later payment or correction stays
    const back = r.paid_until && plan.paidUntil === r.paid_until ? JSON.stringify({ ...plan, paidUntil: r.paid_from || '' }) : old;
    await db.batch([
      db.prepare('UPDATE tenants SET plan = ?2 WHERE id = ?1 AND plan IS ?3 AND EXISTS (SELECT 1 FROM subscription_invoices WHERE id = ?4 AND status = ?5)').bind(t.id, back, old, pid, 'PAID'),
      db.prepare("UPDATE subscription_invoices SET status = 'CANCELLED', reason = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'PAID'").bind(pid, reason, Date.now()),
    ]);
  }
  return paymentView(await db.prepare('SELECT * FROM subscription_invoices WHERE id = ?1').bind(pid).first());
}
