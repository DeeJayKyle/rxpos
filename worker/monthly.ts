// The month in one email (1.57): on the 1st, at 7 am in Uganda, each pharmacy that switched it on (Settings → Alerts,
// settings.monthlyReport) gets last month's sales, profit, expenses, debts and stock value, to the addresses of its evening
// summary. The debts and the stock are those of the month's end, not of the morning it is sent. Brevo sends it, once per
// pharmacy and month (worker/nightly.ts keeps the record and tries a refused email again).
import { eatDay, summarise, handLosses, REFUNDS_SQL } from './summary.ts';
import { tryAgain } from './nightly.ts';
import { balancesAt } from './window.ts';
import { catalogCost } from './dailystock.ts';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const eatStart = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') - 3 * 3600e3).toISOString();
const shift = (ym: string, n: number) => { const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
export const monthLabel = (ym: string) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The month before the one [now] is in, on the pharmacy's clock: { ym, from, to (day after), startIso, endIso } */
export function lastMonth(now = new Date()) {
  const here = eatDay(now).day.slice(0, 7), ym = shift(here, -1), from = ym + '-01', to = here + '-01';
  return { ym, from, to, startIso: eatStart(from), endIso: eatStart(to) };
}
/** Time to send it: the 1st, 7 to 9 am in Uganda (every 5-minute run in between; each pharmacy is sent once) */
export const monthlyDue = (at: Date) => at.getUTCDate() === 1 && (at.getUTCHours() === 4 || at.getUTCHours() === 5);

const positives = (o: Record<string, any> = {}) => Object.values<any>(o).filter((v) => v > 0.5);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function monthlyText(name: string, ym: string, f: any, before: any, end: any, money: (n: any) => string) {
  const change = (now: number, was: number) => (was > 0 ? ` (${now >= was ? 'up' : 'down'} ${Math.abs(Math.round(((now - was) / was) * 100))}% on ${monthLabel(shift(ym, -1)).split(' ')[0]})` : '');
  const L = [`${name}: ${monthLabel(ym)}`, '',
    `Sales after refunds: ${money(f.total)}${change(f.total, before?.total || 0)}`, `Number of sales: ${f.count}`,
    `Gross profit: ${money(f.profit)}${change(f.profit, before?.profit || 0)}`, `Expenses: ${money(f.expenses)}`, `Left after expenses: ${money(f.net)}`];
  if (f.refunds > 0) L.push(`Refunds: ${f.refunds} (${money(f.refundValue)})`);
  if (f.discounts > 0) L.push(`Discounts given: ${money(f.discounts)}`);
  if (f.losses > 0) L.push(`Stock taken off by counts, adjustments and write-offs: ${money(f.losses)}`);
  if (end) L.push('', `At the end of ${monthLabel(ym).split(' ')[0]}:`, `  Stock on the shelves, at cost: ${money(end.stock)}`, `  Customers owe you: ${money(end.customers)}${end.customersN ? ` (${end.customersN} customer${end.customersN === 1 ? '' : 's'})` : ''}`,
    ...(end.insurers > 0 ? [`  Insurers owe you: ${money(end.insurers)}`] : []), `  You owe suppliers: ${money(end.suppliers)}`);
  if (f.byBranch.length > 1) L.push('', 'Sales by branch:', ...f.byBranch.map(([k, v]: any) => `  ${k}: ${money(v)}`));
  if (f.byPay.length) L.push('', 'How it was paid:', ...f.byPay.map(([k, v]: any) => `  ${k}: ${money(v)}`));
  if (f.top.length) L.push('', 'Best sellers:', ...f.top.map((t: any) => `  ${t.name}: ${t.qty} (${money(t.value)})`));
  L.push('', 'The full figures are in RxPOS, under Reports.', '— RxPOS');
  return L.join('\n');
}

export async function monthlyReports(env: any, { now = new Date(), dry = false, tenantId = null, ledger = null, epochOf }: Record<string, any> = {}) {
  const db = env.DB, m = lastMonth(now), out: any[] = [];
  const tenants = (await db.prepare("SELECT id, name FROM tenants WHERE status IS NULL OR status = 'active'").all()).results.filter((t: any) => !tenantId || t.id === tenantId);
  for (const t of tenants) {
    let begun = false;
    try {
      const rows = async (sql: string, ...a: string[]) => ((await db.prepare(sql).bind(t.id, ...a).all()).results || []).map((r: any) => { try { return JSON.parse(r.rec); } catch { return null; } }).filter(Boolean);
      const settings = (await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'settings' AND id = 'settings' AND deleted = 0"))[0] || {};
      const to = String(settings.summaryEmails || '').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => EMAIL.test(x)).slice(0, 5);
      if (!tenantId && (!settings.monthlyReport || !to.length)) continue;
      if (ledger && !(await ledger.start(t.id))) continue;
      begun = true;
      const figures = async (from: string, till: string, branches: any[]) => summarise({
        sales: await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3", eatStart(from), eatStart(till)),
        refunds: await rows(REFUNDS_SQL, eatStart(from), eatStart(till)), branches,
        expenses: await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'expenses' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3", from, till) });
      const branches = await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'branches' AND deleted = 0");
      const f: any = await figures(m.from, m.to, branches);
      const before = await figures(shift(m.ym, -1) + '-01', m.from, branches);
      f.losses = (await handLosses(db, t.id, m.startIso, m.endIso)).value;
      let end: any = null;
      try {
        const b: any = await balancesAt(env, t.id, m.endIso, { epochOf });
        const cost = new Map<string, number>();
        for (const r of (await db.prepare("SELECT t, id, json_extract(rec, '$.cost') c FROM records WHERE tenant = ?1 AND t IN ('products', 'batches') AND deleted = 0").bind(t.id).all()).results || []) cost.set(r.t + '|' + r.id, Number(r.c) || 0);
        end = { stock: sum(b.stock.filter((x: any) => x.qty > 0).map((x: any) => x.qty * (cost.get('batches|' + x.batch) || cost.get('products|' + x.product) || catalogCost(String(x.product)) || 0))),
          customers: sum(positives(b.customer)), customersN: positives(b.customer).length, insurers: sum(positives(b.insurer)), suppliers: sum(positives(b.supplier)) };
      } catch (e: any) { console.warn('monthly report: no balances', t.id, e.message); }
      const money = (n: any) => `${settings.currency || 'UGX'} ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
      const text = monthlyText(settings.name || t.name, m.ym, f, before, end, money);
      let sent = 0, error = '';
      if (!dry) {
        if (!to.length) error = 'Add an email address first, then save';
        else if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) error = 'email not set up';
        else for (const email of to) {
          const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'RxPOS' }, to: [{ email }], subject: `${settings.name || t.name}: ${monthLabel(m.ym)}`, textContent: text }) }).catch((e) => ({ ok: false, status: e.message }));
          if (r.ok) sent++; else error = 'Brevo ' + r.status;
        }
      }
      out.push({ tenant: t.id, day: m.ym, to, sent, error, text, figures: f, end });
      if (ledger) await ledger.finish(t.id, !tryAgain({ error, sent }), error);
    } catch (e: any) {
      out.push({ tenant: t.id, error: e.message });
      if (ledger && begun) await ledger.finish(t.id, false, e.message).catch(() => {});
    }
  }
  return out;
}
