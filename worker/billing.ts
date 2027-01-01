// A pharmacy renews its RxPOS plan itself with MTN MoMo or Airtel Money (23 Dec 2026).
//
//   GET  /api/billing               → { plan, networks, invoices }
//   POST /api/billing/renew         { provider, phone } → { invoice }   (the phone is asked to pay)
//   POST /api/billing/status        { id }              → { invoice, plan }
//   POST /api/billing/callback/mtn | airtel             the network says something changed; the cloud then asks it itself
//
// The money goes to the RxPOS owner's own merchant account: the secrets BILLING_MTN_* and BILLING_AIRTEL_*, never the
// keys a pharmacy's till uses. The amount is the plan's price as the owner set it; the device never names it.
// A payment is believed only when the network itself says so (as worker/payments.ts), and each paid invoice moves the
// paid-until date once: the invoice and the plan change in one transaction. The 5-minute job finishes whatever a
// closed browser or a lost callback left. A plan still never locks anything (src/plan.ts).
import { cleanPlan, nextPaidUntil } from '../src/plan.ts';

export const BILLING_DDL = [
  `CREATE TABLE subscription_invoices (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, provider TEXT NOT NULL, ref TEXT NOT NULL, phone TEXT, amount INTEGER NOT NULL, currency TEXT, plan_name TEXT, period TEXT,
    status TEXT NOT NULL, reason TEXT, txid TEXT, by_name TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0,
    paid_from TEXT, paid_until TEXT, paid_at INTEGER, applied_at INTEGER, method TEXT, note TEXT)`, // method, note: recorded by the owner (worker/ownerpayments.ts)
  'CREATE INDEX subscription_invoices_tenant ON subscription_invoices(tenant, created_at)',
  'CREATE UNIQUE INDEX subscription_invoices_ref ON subscription_invoices(provider, ref)',
];
const EXPIRE_MS = 48 * 3600_000, ASK_AGAIN_MS = 4_000, WAIT_MS = 10 * 60_000;

/** The owner's merchant keys, in the names the payment networks' code reads */
export function billingEnv(env: any) {
  const out: any = { AIRTEL_RELAY_URL: env.AIRTEL_RELAY_URL, AIRTEL_RELAY_KEY: env.AIRTEL_RELAY_KEY, __tenant: '__billing__' };
  for (const [k, v] of Object.entries(env)) if (/^BILLING_(MTN|AIRTEL)_/.test(k)) out[k.slice(8)] = v;
  return out;
}
const view = (r: any) => r && ({ id: r.id, provider: r.provider, ...(r.provider === 'owner' ? { method: r.method || '', receipt: r.ref } : {}), phone: r.phone, amount: r.amount, currency: r.currency, plan: r.plan_name || '', period: r.period, status: r.status, reason: r.reason || '', txid: r.txid || '',
  by: r.by_name || '', createdAt: new Date(r.created_at).toISOString(), paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null, paidUntil: r.paid_until || null });
const get = (db: any, id: string) => db.prepare('SELECT * FROM subscription_invoices WHERE id = ?1').bind(id).first();
const eatToday = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const readPlan = (text: any) => { try { return cleanPlan(JSON.parse(text || '{}')); } catch { return cleanPlan({}); } };

/** A confirmed payment: the invoice becomes PAID and the plan moves on, together and only once. */
async function markPaid(db: any, inv: any, txid: string) {
  for (let i = 0; i < 4; i++) {
    const t = await db.prepare('SELECT plan FROM tenants WHERE id = ?1').bind(inv.tenant).first();
    const old = t?.plan ?? null, plan = readPlan(old), now = Date.now();
    const until = nextPaidUntil(plan.paidUntil, inv.period, eatToday());
    // a trial that pays becomes the ordinary plan
    const next = JSON.stringify({ ...plan, name: plan.name === 'Free trial' ? 'RxPOS' : plan.name, paidUntil: until });
    const [planRes, invRes] = await db.batch([
      db.prepare("UPDATE tenants SET plan = ?2 WHERE id = ?1 AND plan IS ?3 AND EXISTS (SELECT 1 FROM subscription_invoices WHERE id = ?4 AND status = 'PENDING')").bind(inv.tenant, next, old, inv.id),
      db.prepare("UPDATE subscription_invoices SET status = 'PAID', txid = ?2, reason = '', paid_from = ?3, paid_until = ?4, paid_at = ?5, updated_at = ?5, checked_at = ?5 WHERE id = ?1 AND status = 'PENDING' AND (SELECT plan FROM tenants WHERE id = ?6) IS ?7")
        .bind(inv.id, String(txid || '').slice(0, 80), plan.paidUntil || '', until, now, inv.tenant, next),
    ]);
    const after = await get(db, inv.id);
    if (after.status !== 'PENDING') return after; // done here, or by a callback at the same moment
    if (!t) return after; // the pharmacy is gone: left for the owner
    void planRes; void invRes; // the owner changed the plan between the read and the write: read it again
  }
  return get(db, inv.id);
}

/** The renewed plan reaches the pharmacy's devices and the owner. Tried again by the 5-minute job until it worked. */
async function announce(env: any, inv: any, deps: any) {
  if (inv.status !== 'PAID' || inv.applied_at) return inv;
  const name = await deps.publishPlan(env, inv.tenant, `${inv.currency} ${Number(inv.amount).toLocaleString('en-US')} by ${inv.provider === 'airtel' ? 'Airtel Money' : 'MTN MoMo'}${inv.txid ? ', transaction ' + inv.txid : ''}: paid until ${inv.paid_until}`, inv.id);
  const r = await env.DB.prepare('UPDATE subscription_invoices SET applied_at = ?2 WHERE id = ?1 AND applied_at IS NULL').bind(inv.id, Date.now()).run();
  if (r.meta?.changes > 0) await deps.notifyOwner(env, `RxPOS renewal paid: ${name}`, `${name} paid ${inv.currency} ${Number(inv.amount).toLocaleString('en-US')} (${inv.provider}, ${inv.phone}${inv.txid ? ', transaction ' + inv.txid : ''}). Paid until ${inv.paid_until}.`);
  return inv;
}

/** Ask the network about one invoice and act on the answer */
export async function checkInvoice(env: any, inv: any, deps: any) {
  const db = env.DB, now = Date.now();
  if (inv.status === 'PAID') return announce(env, inv, deps);
  if (inv.status !== 'PENDING' || inv.checked_at > now - ASK_AGAIN_MS) return inv;
  const p = deps.PROVIDERS[inv.provider], benv = billingEnv(env);
  await db.prepare('UPDATE subscription_invoices SET checked_at = ?2 WHERE id = ?1').bind(inv.id, now).run();
  if (!p?.enabled(benv)) return inv;
  const s = await p.status(benv, inv.ref).catch(() => ({ status: 'PENDING' }));
  if (s.status === 'SUCCESSFUL') return announce(env, await markPaid(db, inv, s.txid), deps);
  const lapsed = inv.created_at < now - EXPIRE_MS;
  if (s.status === 'FAILED' || lapsed) await db.prepare("UPDATE subscription_invoices SET status = ?2, reason = ?3, updated_at = ?4 WHERE id = ?1 AND status = 'PENDING'")
    .bind(inv.id, s.status === 'FAILED' ? 'FAILED' : 'EXPIRED', String(s.reason || (lapsed ? 'No answer from the network in 2 days' : '')).slice(0, 200), now).run();
  return get(db, inv.id);
}

/** deps: { json, PROVIDERS, can, takeHourly, sign, verify, publishPlan, notifyOwner } (worker/index.ts) */
export async function billingRoutes(env: any, req: any, path: string, body: any, who: any, deps: any) {
  const { json, PROVIDERS } = deps, db = env.DB, benv = billingEnv(env);
  if (!(await deps.can('settings.manage'))) return json({ error: 'Only staff who manage settings can see or renew the plan.' }, 403);
  const plan = readPlan(who.tenantRow.plan);
  const networks = { mtn: PROVIDERS.mtn.enabled(benv), airtel: PROVIDERS.airtel.enabled(benv) };
  if (path === '/api/billing' && req.method === 'GET') {
    const { results } = await db.prepare('SELECT * FROM subscription_invoices WHERE tenant = ?1 ORDER BY created_at DESC LIMIT 12').bind(who.tenant).all();
    return json({ plan, networks, invoices: results.map(view) });
  }
  if (path === '/api/billing/renew' && req.method === 'POST') {
    const p = Object.hasOwn(networks, body.provider) ? PROVIDERS[body.provider] : null;
    if (!p?.enabled(benv)) return json({ error: 'Paying for your plan this way is not switched on yet. Please contact your RxPOS provider.' }, 400);
    if (!(plan.price > 0)) return json({ error: 'No price is set for your plan yet. Please contact your RxPOS provider.' }, 400);
    const digits = String(body.phone || '').replace(/\D/g, ''), phone = digits.startsWith('0') ? '256' + digits.slice(1) : digits;
    if (!/^256\d{9}$/.test(phone)) return json({ error: 'Enter the Mobile Money number that will pay, for example 0772 123456.' }, 400);
    // a request still waiting is finished first, so nobody pays twice
    const open = await db.prepare("SELECT * FROM subscription_invoices WHERE tenant = ?1 AND status = 'PENDING' AND created_at > ?2 ORDER BY created_at DESC LIMIT 1").bind(who.tenant, Date.now() - WAIT_MS).first();
    if (open) {
      const cur = await checkInvoice(env, open, deps);
      if (cur.status !== 'FAILED') return json({ error: cur.status === 'PAID' ? `Your plan was just paid until ${cur.paid_until}.` : 'A payment request is already waiting on the phone. Approve it, or wait 10 minutes to send another.', invoice: view(cur) }, 409);
    }
    if (!(await deps.takeHourly(env, '__billing__:' + who.tenant, 6))) return json({ error: 'Too many payment requests right now. Please try again in an hour.' }, 429);
    const id = crypto.randomUUID(), ref = p.newRef('RXPLAN'), now = Date.now();
    // one request at a time even when two people press the button together
    const made = await db.prepare(`INSERT INTO subscription_invoices (id, tenant, provider, ref, phone, amount, currency, plan_name, period, status, by_name, created_at, updated_at, checked_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'PENDING', ?10, ?11, ?11, 0 WHERE NOT EXISTS (SELECT 1 FROM subscription_invoices WHERE tenant = ?2 AND status = 'PENDING' AND created_at > ?12)`)
      .bind(id, who.tenant, body.provider, ref, phone, plan.price, plan.currency, plan.name, plan.period, String(who.name || 'sync key').slice(0, 80), now, now - WAIT_MS).run();
    if (!(made.meta?.changes > 0)) return json({ error: 'A payment request is already waiting on the phone.' }, 409);
    const callback = body.provider === 'mtn' && env.PAY_CALLBACK_BASE ? `${String(env.PAY_CALLBACK_BASE).replace(/\/+$/, '')}/api/billing/callback/mtn?id=${id}&s=${await deps.sign('billing:' + id)}` : '';
    try { await p.request(benv, { ref, phone, amount: plan.price, reference: 'RXPOS PLAN', note: `RxPOS plan for ${who.tenantRow.name}`, callback }); }
    catch (e: any) {
      const reason = String(e.message || 'Refused').slice(0, 200);
      await db.prepare("UPDATE subscription_invoices SET status = 'FAILED', reason = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'PENDING'").bind(id, reason, Date.now()).run();
      return json({ error: reason, invoice: view(await get(db, id)) }, 502);
    }
    return json({ invoice: view(await get(db, id)) });
  }
  if (path === '/api/billing/status' && req.method === 'POST') {
    const inv = await get(db, String(body.id || ''));
    if (!inv || inv.tenant !== who.tenant) return json({ error: 'No such payment.' }, 404);
    const cur = await checkInvoice(env, inv, deps);
    const t = await db.prepare('SELECT plan FROM tenants WHERE id = ?1').bind(who.tenant).first();
    return json({ invoice: view(cur), plan: readPlan(t?.plan) });
  }
  return json({ error: 'Not found' }, 404);
}

/** The networks' callbacks. What they say is not believed: they only make the cloud ask the network. */
export async function billingCallback(env: any, provider: string, url: URL, body: any, deps: any) {
  let inv: any;
  if (provider === 'mtn') {
    const id = url.searchParams.get('id') || '';
    if (!id || !(await deps.verify('billing:' + id, url.searchParams.get('s') || ''))) return deps.json({ error: 'Not a callback from this cloud' }, 403);
    inv = await get(env.DB, id);
  } else {
    const ref = body?.transaction?.id;
    if (!ref || typeof ref !== 'string' || ref.length > 64) return deps.json({ error: 'Missing transaction id' }, 400);
    inv = await env.DB.prepare("SELECT * FROM subscription_invoices WHERE provider = 'airtel' AND ref = ?1").bind(ref).first();
  }
  if (inv) await checkInvoice(env, inv, deps);
  return deps.json({ ok: true });
}

/** Every 5 minutes: invoices still waiting, and paid ones whose plan has not reached the pharmacy yet */
export async function reconcileInvoices(env: any, deps: any) {
  const { results } = await env.DB.prepare("SELECT * FROM subscription_invoices WHERE (status = 'PENDING' AND checked_at < ?1) OR (status = 'PAID' AND applied_at IS NULL) ORDER BY checked_at LIMIT 20").bind(Date.now() - 60_000).all();
  let settled = 0;
  for (const r of results) {
    try { if ((await checkInvoice(env, r, deps)).status !== 'PENDING') settled++; } catch (e: any) { console.warn('invoice not checked', r.id, e.message); }
  }
  return { checked: results.length, settled };
}
