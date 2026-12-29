// Daily owner summary: every evening each pharmacy that set "Daily summary emails" (Settings → Alerts) gets the
// day's figures by email: sales and how they were paid, profit, expenses, refunds and discounts, per branch, the
// best sellers, and stock that needs attention. The same text is shown in the app (Weekly Summary → Today) with a
// WhatsApp share button. Sent through Brevo (BREVO_API_KEY), like password emails.

import { tryAgain } from './nightly.ts';
import { cashupsBetween, cashupLines } from './cashups.ts';
import { sumBreakdowns } from '../src/tax.ts';
import { totalByMethod } from '../src/tenders.ts';
import { catalogCost } from './dailystock.ts';
import { formatDate } from '../src/dateformat.ts';
import { missingStock, missingValue, deliveryRefs } from '../src/deliverystock.ts';

const EAT = 3 * 3600e3; // Uganda is UTC+3 all year
const pad = (n: number) => String(n).padStart(2, '0');
/** The local (EAT) day of a moment, YYYY-MM-DD, and that day's start / end as UTC ISO strings */
export function eatDay(now = new Date()) {
  const l = new Date(now.getTime() + EAT);
  const day = `${l.getUTCFullYear()}-${pad(l.getUTCMonth() + 1)}-${pad(l.getUTCDate())}`;
  const start = new Date(Date.parse(day + 'T00:00:00Z') - EAT);
  return { day, startIso: start.toISOString(), endIso: new Date(start.getTime() + 864e5).toISOString() };
}

/** When a refunded sale was refunded (records from before refundedAt was kept fall back to the sale's own date) */
export const refundedOn = (s: any) => s.refundedAt || s.date;
/** SQL for the refunds made in [?2, ?3): refunded sales whose refund (not the sale) falls in the period */
export const REFUNDS_SQL = "SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND json_extract(rec, '$.status') = 'refunded' AND COALESCE(json_extract(rec, '$.refundedAt'), json_extract(rec, '$.date')) >= ?2 AND COALESCE(json_extract(rec, '$.refundedAt'), json_extract(rec, '$.date')) < ?3";

/**
 * Plain figures for a period (pure: also used by the tests). [sales] are the sales MADE in the period, refunded later
 * or not; [refunds] are the refunds MADE in the period, whenever their sale was (Nov 2026: a refund counts on the day
 * it happens, as in Finance and Shifts, not on its sale's day). Without [refunds], the refunded ones among [sales].
 */
export function summarise({ sales: all, refunds = all.filter((s: any) => s.status === 'refunded'), expenses, branches = [], lowStock = [], expiring = [] }: any) {
  const sum = (a: any[], f: any) => a.reduce((x: number, y: any) => x + (Number(f(y)) || 0), 0);
  const costOf = (s: any) => sum(s.items || [], (i: any) => (i.cost || 0) * i.qty);
  // Nov 2026: a return of part of a sale (src/returns.ts) is a refund made on its own day; its figures are negative
  const sales = all.filter((s: any) => !s.returnOf), rets = all.filter((s: any) => s.returnOf);
  const gross = sum(sales, (s: any) => s.total), refundValue = sum(refunds, (s: any) => s.total) - sum(rets, (s: any) => s.total);
  const total = gross - refundValue;
  const cost = sum(sales, costOf) - sum(refunds, costOf) + sum(rets, costOf);
  const tax = sum(sales, (s: any) => s.tax) - sum(refunds, (s: any) => s.tax) + sum(rets, (s: any) => s.tax);
  // VAT by category (src/tax.ts), after the refunds and returns made in the period
  const vat = sumBreakdowns([...sales.map((s: any) => [s, 1]), ...refunds.map((s: any) => [s, -1]), ...rets.map((s: any) => [s, 1])]).filter((r) => r.net || r.tax);
  // takings by payment (a split sale under each of its parts, src/tenders.ts) and by branch, after the refunds
  const lists: any[] = [[sales, 1], [refunds, -1], [rets, 1]];
  const byPay: Record<string, any> = {}, byBranch: Record<string, any> = {};
  for (const [list, sign] of lists) for (const s of list) {
    for (const [k, v] of totalByMethod(s)) byPay[k] = (byPay[k] || 0) + sign * (Number(v) || 0);
    const b = s.branchId || 'main'; byBranch[b] = (byBranch[b] || 0) + sign * (Number(s.total) || 0);
  }
  // still owed: the period's sales on credit that were not refunded
  const credit = sum([...sales.filter((s: any) => s.status !== 'refunded'), ...rets], (s: any) => s.total - (s.paid ?? s.total));
  const items: Record<string, any> = {};
  for (const [list, sign] of lists) for (const s of list) for (const i of s.items || []) {
    const r = (items[i.name] ||= { name: i.name, qty: 0, value: 0 }); r.qty += sign * i.qty; r.value += sign * i.qty * i.price;
  }
  const exp = sum(expenses, (e: any) => e.amount);
  return {
    count: sales.length, gross, total, cost, profit: total - tax - cost, tax, vat, expenses: exp, net: total - tax - cost - exp,
    discounts: sum(sales, (s: any) => s.discount) + sum(rets, (s: any) => s.discount), refunds: refunds.length + rets.length, refundValue, credit,
    byPay: Object.entries(byPay).filter(([, v]) => v).sort((a, b) => b[1] - a[1]),
    byBranch: Object.entries(byBranch).map(([id, v]) => [branches.find((b: any) => b.id === id)?.name || (id === 'main' ? 'Main branch' : id), v]).sort((a, b) => b[1] - a[1]),
    top: Object.values(items).filter((t) => t.qty > 0).sort((a, b) => b.value - a.value).slice(0, 5), lowStock, expiring,
  };
}

/** The message: short lines that read well in an email and on WhatsApp */
export function summaryText(name: any, day: string, f: any, money: any) {
  const L = [`${name}: daily summary for ${formatDate(day)}`, '',
    `Sales: ${money(f.gross ?? f.total)} (${f.count} sale${f.count === 1 ? '' : 's'})`,
    ...(f.refunds > 0 ? [`Refunds made today: ${f.refunds} (${money(f.refundValue)})`, `Sales after refunds: ${money(f.total)}`] : []),
    ...f.byPay.map(([k, v]: any) => `  ${k}: ${money(v)}`),
    ...(f.credit > 0 ? [`  of which on credit: ${money(f.credit)}`] : []),
    `Gross profit: ${money(f.profit)}`, `Expenses: ${money(f.expenses)}`, `Net for the day: ${money(f.net)}`];
  if (f.discounts > 0) L.push(`Discounts given: ${money(f.discounts)}`);
  if (f.byBranch.length > 1) L.push('', 'By branch:', ...f.byBranch.map(([k, v]: any) => `  ${k}: ${money(v)}`));
  if (f.top.length) L.push('', 'Best sellers:', ...f.top.map((t: any) => `  ${t.name}: ${t.qty} (${money(t.value)})`));
  if (f.expiring.length) L.push('', `Expiring within 30 days: ${f.expiring.length} batch${f.expiring.length === 1 ? '' : 'es'}`, ...f.expiring.slice(0, 5).map((e: any) => `  ${e}`));
  if (f.lowStock.length) L.push('', `Low stock: ${f.lowStock.length}`, ...f.lowStock.slice(0, 5).map((e: any) => `  ${e}`));
  // stock review (27 Nov 2026): what hand changes took off today, with the biggest ones and who made them
  if (f.handLoss?.value > 0) L.push('', `Stock taken off by counts, adjustments, edits and write-offs: ${money(f.handLoss.value)}`, ...f.handLoss.top.map((x: any) => `  ${x.medicine}: ${x.qty} (${money(x.value)}) · ${x.type}${x.by ? ' by ' + x.by : ''}`));
  // 23 Dec 2026: the day's shift cash-ups, with whoever was over or short
  L.push(...cashupLines(f.cashups, money));
  // a delivery whose stock never went in (src/deliverystock.ts, Pharmcare 11 Dec 2026): said every evening until it is put back
  if (f.noStock?.length) L.push('', `Deliveries whose stock never went in: ${f.noStock.length} (open each in Purchase History and put the stock back)`, ...f.noStock.slice(0, 5).map((x: any) => `  ${x.number} from ${x.supplier} on ${formatDate(x.date)}: ${x.lines} line${x.lines === 1 ? '' : 's'}, ${money(x.value)}`));
  L.push('', '— RxPOS');
  return L.join('\n');
}

/** The stock lines of these deliveries (by their refs, or into their own batches), read by date so the date index is
 *  used: a delivery's stock lines are dated on or after the day before it (or before today, for one dated ahead) */
export async function deliveryMoves(db: any, tenant: any, deliveries: any[], today: string) {
  const refs = JSON.stringify([...new Set<string>(deliveries.flatMap((p: any) => [...deliveryRefs(p)]))]);
  const lots = JSON.stringify([...new Set<string>(deliveries.flatMap((p: any) => (p.items || []).map((i: any) => String(i?.batchId || '')).filter(Boolean)))]);
  const first = deliveries.map((p: any) => String(p.date || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).concat(today).sort()[0];
  const from = new Date(Date.parse(first + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  const { results } = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.type') IN ('Purchase', 'Purchase edit') AND (json_extract(rec, '$.ref') IN (SELECT value FROM json_each(?3)) OR json_extract(rec, '$.batchId') IN (SELECT value FROM json_each(?4)))").bind(tenant, from, refs, lots).all();
  return (results || []).map((r: any) => { try { return JSON.parse(r.rec); } catch { return null; } }).filter(Boolean);
}

/** The last 31 days' deliveries whose stock never went in (src/deliverystock.ts): [{ number, supplier, date, lines, value }] */
export async function deliveriesWithoutStock(db: any, tenant: any, day: string) {
  const since = new Date(Date.parse(day + 'T00:00:00Z') - 30 * 864e5).toISOString().slice(0, 10);
  const all = (sql: string, ...a: string[]) => db.prepare(sql).bind(tenant, ...a).all().then((r: any) => (r.results || []).map((x: any) => { try { return JSON.parse(x.rec); } catch { return null; } }).filter(Boolean));
  const deliveries = await all("SELECT rec FROM records WHERE tenant = ?1 AND t = 'purchases' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2", since);
  if (!deliveries.length) return [];
  const moves = await deliveryMoves(db, tenant, deliveries, day);
  return deliveries.map((p: any) => ({ p, lines: missingStock(p, moves) })).filter((x: any) => x.lines.length)
    .map(({ p, lines }: any) => ({ number: p.number || '—', supplier: p.supplierName || '—', date: p.date || '', lines: lines.length, value: missingValue(lines) }))
    .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
}

/** Stock review (27 Nov 2026): what the day's hand changes (counts, adjustments, inventory edits, write-offs) took
 *  off, at cost: { value, top: the five biggest [{ medicine, qty, value, type, by }] } */
export async function handLosses(db: any, tenant: any, startIso: string, endIso: string) {
  const all = (sql: string, ...a: string[]) => db.prepare(sql).bind(tenant, ...a).all().then((r: any) => (r.results || []).map((x: any) => { try { return JSON.parse(x.rec); } catch { return null; } }).filter(Boolean));
  const moves = await all("SELECT rec FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3 AND json_extract(rec, '$.qty') < 0 AND json_extract(rec, '$.type') IN ('Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off')", startIso, endIso);
  if (!moves.length) return { value: 0, top: [] };
  const ids = (list: any[]) => JSON.stringify([...new Set<any>(list.filter(Boolean).map(String))]);
  const prods = new Map<any, any>((await all("SELECT rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))", ids(moves.map((m: any) => m.productId)))).map((p: any) => [String(p.id), p]));
  const lots = new Map<any, any>((await all("SELECT rec FROM records WHERE tenant = ?1 AND t = 'batches' AND deleted = 0 AND id IN (SELECT value FROM json_each(?2))", ids(moves.map((m: any) => m.batchId)))).map((b: any) => [String(b.id), b]));
  const rows = moves.map((m: any) => {
    const cost = Number(lots.get(String(m.batchId))?.cost) || Number(prods.get(String(m.productId))?.cost) || catalogCost(String(m.productId));
    return { medicine: prods.get(String(m.productId))?.name || String(m.productId), qty: Math.round(-Number(m.qty) * 100) / 100, value: -Number(m.qty) * cost, type: m.type, by: m.user || '' };
  });
  return { value: Math.round(rows.reduce((a: any, r: any) => a + r.value, 0)), top: rows.sort((a: any, b: any) => b.value - a.value).slice(0, 5).map((r: any) => ({ ...r, value: Math.round(r.value) })) };
}

/** Stock that needs attention on [day]: batches with stock expiring within 30 days, medicines at or below their reorder level */
export async function attention(db: any, tenant: any, day: string) {
  const rows = async (sql: string, ...args: (string | undefined)[]) => (await db.prepare(sql).bind(tenant, ...args).all()).results.map((r: any) => JSON.parse(r.rec || 'null')).filter(Boolean);
  const stock = (await db.prepare("SELECT json_extract(rec, '$.batchId') b, json_extract(rec, '$.productId') p, SUM(json_extract(rec, '$.qty')) q FROM records WHERE tenant = ?1 AND t = 'movements' AND deleted = 0 GROUP BY b, p").bind(tenant).all()).results;
  const byBatch = new Map<any, any>(stock.filter((s: any) => s.q > 0 && s.b).map((s: any) => [s.b, s.q]));
  const byProduct = new Map<any, any>(); for (const s of stock) byProduct.set(s.p, (byProduct.get(s.p) || 0) + s.q);
  const soon = new Date(Date.parse(day) + 30 * 864e5).toISOString().slice(0, 10);
  const batches = (await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'batches' AND deleted = 0 AND json_extract(rec, '$.expiry') != '' AND json_extract(rec, '$.expiry') <= ?2", soon)).filter((b: any) => byBatch.get(b.id) > 0);
  const products = await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0 AND json_extract(rec, '$.reorder') > 0");
  const name = new Map<any, any>((await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'products' AND deleted = 0")).map((p: any) => [p.id, p.name]));
  return {
    expiring: batches.sort((a: any, b: any) => a.expiry.localeCompare(b.expiry)).map((b: any) => ({ medicine: name.get(b.productId) || 'Medicine', batch: b.batch, left: byBatch.get(b.id), expiry: b.expiry })),
    // 2026-11-17 audit: out of stock (0 or less) is the most urgent kind of low, and used to be left out
    low: products.filter((p: any) => { const q = byProduct.get(p.id) || 0; return q <= p.reorder; }).map((p: any) => ({ medicine: p.name, left: byProduct.get(p.id) || 0, reorder: p.reorder })),
  };
}

/** The SMS version (29 Nov 2026, from the UgaPOS review): the few figures an owner reads on a phone, in at most two SMS
 *  parts (306 characters), so it costs little to send every evening */
export function summarySms(name: any, day: string, f: any, money: any) {
  const parts = [`${name} ${formatDate(day)}`, `Sales ${money(f.total)} (${f.count})`, `Profit ${money(f.profit)}`, `Expenses ${money(f.expenses)}`, `Net ${money(f.net)}`];
  if (f.refunds > 0) parts.push(`Refunds ${f.refunds}`);
  if (f.credit > 0) parts.push(`On credit ${money(f.credit)}`);
  if (f.lowStock?.length) parts.push(`Low stock ${f.lowStock.length}`);
  if (f.expiring?.length) parts.push(`Expiring ${f.expiring.length}`);
  if (f.handLoss?.value > 0) parts.push(`Stock taken off ${money(f.handLoss.value)}`);
  if (f.noStock?.length) parts.push(`${f.noStock.length} deliver${f.noStock.length === 1 ? "y" : "ies"} without stock`);
  let text = parts.join('. ') + '. RxPOS';
  while (text.length > 306 && parts.length > 2) { parts.pop(); text = parts.join('. ') + '. RxPOS'; }
  return text.slice(0, 306);
}

/** Phone numbers for the evening SMS (Settings → Alerts): at most 3, written any way (0772…, +256 772…) */
export const summaryPhones = (settings: any) => String(settings.summaryPhones || '').split(/[,;]+/).map((x) => x.replace(/[^\d+]/g, ''))
  .map((x) => (x.startsWith('+') ? x.slice(1) : x.startsWith('0') ? '256' + x.slice(1) : x)).filter((x) => /^\d{10,15}$/.test(x)).slice(0, 3);

const fmtMoney = (settings: any) => (n: any) => `${settings.currency || 'UGX'} ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

/** Build (and unless dry, email and SMS) today's summary for every pharmacy that asked for it.
 *  sms(tenantRow, phones, text) → { sent, error } sends through that pharmacy's own SMS keys (worker/index.ts). */
/** ledger (worker/nightly.ts): the nightly run passes it, so each pharmacy is sent once and a failure is tried again */
export async function dailySummaries(env: any, { now = new Date(), dry = false, tenantId = null, sms = null, ledger = null }: Record<string, any> = {}) {
  const db = env.DB;
  const { day, startIso, endIso } = eatDay(now);
  const tenants = (await db.prepare("SELECT id, name, status, secrets FROM tenants WHERE status IS NULL OR status = 'active'").all()).results.filter((t: any) => !tenantId || t.id === tenantId);
  const out = [];
  for (const t of tenants) {
    // 2026-11-17 audit: one pharmacy's bad record no longer stops every later pharmacy's email
    try {
    const rec = async (table: string, id: string) => { const r = await db.prepare('SELECT rec FROM records WHERE tenant = ?1 AND t = ?2 AND id = ?3 AND deleted = 0').bind(t.id, table, id).first(); return r ? JSON.parse(r.rec || 'null') : null; };
    const settings = (await rec('settings', 'settings')) || {};
    const to = String(settings.summaryEmails || '').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).slice(0, 5);
    const phones = summaryPhones(settings);
    if (!to.length && !phones.length && !tenantId) continue;
    if (ledger && !(await ledger.start(t.id))) continue; // done already, being sent by another run, or out of tries
    const rows = async (sql: string, ...args: (string | undefined)[]) => (await db.prepare(sql).bind(t.id, ...args).all()).results.map((r: any) => JSON.parse(r.rec || 'null')).filter(Boolean);
    const sales = await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3", startIso, endIso);
    const refunds = await rows(REFUNDS_SQL, startIso, endIso);
    const expenses = await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'expenses' AND deleted = 0 AND json_extract(rec, '$.date') >= ?2 AND json_extract(rec, '$.date') < ?3", day, day + '~');
    const branches = await rows("SELECT rec FROM records WHERE tenant = ?1 AND t = 'branches' AND deleted = 0");
    const att = await attention(db, t.id, day);
    const expiring = att.expiring.map((b: any) => `${b.medicine} batch ${b.batch}: ${b.left} left, expires ${formatDate(b.expiry)}`);
    const lowStock = att.low.map((p: any) => `${p.medicine}: ${p.left} left (reorder at ${p.reorder})`);
    const f = { ...summarise({ sales, refunds, expenses, branches, lowStock, expiring }), handLoss: await handLosses(db, t.id, startIso, endIso), cashups: await cashupsBetween(db, t.id, startIso, endIso).catch(() => null), noStock: await deliveriesWithoutStock(db, t.id, day).catch(() => []) };
    const text = summaryText(settings.name || t.name, day, f, fmtMoney(settings));
    let sent = 0, error = '';
    if (!dry && to.length) {
      if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) error = 'email not set up';
      else for (const email of to) {
        const r = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'RxPOS' }, to: [{ email }], subject: `${settings.name || t.name}: ${fmtMoney(settings)(f.total)} sales on ${formatDate(day)}`, textContent: text }),
        }).catch((e) => ({ ok: false, status: e.message }));
        if (r.ok) sent++; else error = 'Brevo ' + r.status;
      }
    }
    const smsText = summarySms(settings.name || t.name, day, f, fmtMoney(settings));
    let smsSent = 0, smsError = '';
    if (!dry && phones.length) {
      if (!sms) smsError = 'SMS is not set up';
      else { const r = await sms(t, phones, smsText).catch((e: any) => ({ sent: 0, error: e.message })); smsSent = r.sent || 0; smsError = r.error || ''; }
    }
    out.push({ tenant: t.id, day, to, sent, error, phones, smsSent, smsError, smsText, figures: f, text });
    if (ledger) await ledger.finish(t.id, !tryAgain({ error: error || smsError, sent, smsSent }), error || smsError);
      } catch (e: any) {
        console.warn('scheduled job skipped a pharmacy', t.id, e.message); out.push({ tenant: t.id, error: e.message });
        if (ledger) await ledger.finish(t.id, false, e.message).catch(() => {});
      }
  }
  return out;
}

/** The morning list (27 Nov 2026, from the SmarterPOS review): at 7 am in Uganda, for each pharmacy that switched it on
 *  (settings.morningLowStock), what is at or below its reorder level and what expires within 30 days, to the same
 *  addresses as the evening summary. Nothing is sent when nothing needs ordering. Never throws for one pharmacy. */
export function morningText(name: any, day: string, att: any) {
  const low = att.low.slice().sort((a: any, b: any) => a.left - b.left);
  return [`${name}: to order this morning (${formatDate(day)})`, '',
    low.length ? `At or below the reorder level (${low.length}):` : 'Nothing is at or below its reorder level.',
    ...low.slice(0, 60).map((p: any) => `• ${p.medicine}: ${p.left <= 0 ? 'OUT OF STOCK' : `${p.left} left`} (reorder at ${p.reorder})`),
    low.length > 60 ? `…and ${low.length - 60} more (Reorder page in RxPOS)` : '',
    att.expiring.length ? `\nExpiring within 30 days (${att.expiring.length}): sell first or return` : '',
    ...att.expiring.slice(0, 20).map((b: any) => `• ${b.medicine} batch ${b.batch}: ${b.left} left, expires ${formatDate(b.expiry)}`),
    '', 'Draft the orders in RxPOS → Reorder. Nothing is ordered until you send it.'].filter((x) => x !== '').join('\n');
}
export async function morningLowStock(env: any, { now = new Date(), dry = false }: Record<string, any> = {}) {
  const db = env.DB;
  const { day } = eatDay(now);
  const tenants = (await db.prepare("SELECT id, name FROM tenants WHERE status IS NULL OR status = 'active'").all()).results;
  const out = [];
  for (const t of tenants) {
    try {
      const r = await db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'settings' AND id = 'settings' AND deleted = 0").bind(t.id).first();
      const settings = r ? JSON.parse(r.rec || '{}') : {};
      if (!settings.morningLowStock) continue;
      const to = String(settings.summaryEmails || '').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).slice(0, 5);
      if (!to.length) continue;
      const att = await attention(db, t.id, day);
      if (!att.low.length && !att.expiring.length) { out.push({ tenant: t.id, sent: 0, skipped: 'nothing to order' }); continue; }
      const text = morningText(settings.name || t.name, day, att);
      let sent = 0, error = '';
      if (!dry) {
        if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) error = 'email not set up';
        else for (const email of to) {
          const res = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'RxPOS' }, to: [{ email }], subject: `${settings.name || t.name}: ${att.low.length} to order this morning`, textContent: text }),
          }).catch((e) => ({ ok: false, status: e.message }));
          if (res.ok) sent++; else error = 'Brevo ' + res.status;
        }
      }
      out.push({ tenant: t.id, sent, error, text });
    } catch (e: any) { out.push({ tenant: t.id, error: e.message }); }
  }
  return out;
}
