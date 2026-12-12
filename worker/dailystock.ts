// Daily stock sheet: for each day (Uganda time), the figures a pharmacy keeps in its own daily sheet, worked out from
// the cloud's records so they are the same on every device and correct themselves when a till sends its sales late:
//   Sales · Opening stock value · Purchases (stock added at cost) · Closing stock value · Cost of stock sold · Profit ·
//   Expenses · Other stock changes
// Stock value is what the app shows as Inventory value (store.jsx → batchValue): every batch's stock (the sum of its
// stock movements) × the medicine's current cost (the batch's own cost only if the medicine has none), expired batches
// not included. Changing a medicine's cost therefore revalues all of its stock, on every day of the sheet.
// Opening = the day before's closing; Closing = Opening + Purchases − Cost of stock sold − Other stock changes, where
// Other is everything else that moved the value: write-offs, stock counts, adjustments, transfers, batches that
// expired, stock loaded at the start. A Google Sheet reads it with =IMPORTDATA(<link>) (Settings → Data & backup).
import catalog from '../src/data/catalog.json' with { type: 'json' };
import { unitScaleAt, UNIT_CHANGE } from '../src/packs.ts';
import { tendersOf } from '../src/tenders.ts';

const EAT = 3 * 3600e3; // Uganda is UTC+3 all year
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thur', 'Fri', 'Sat']; // as the pharmacy's sheet writes them
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PURCHASE = new Set<any>(['Purchase', 'Purchase edit', 'Supplier return']);
const SOLD = new Set<any>(['Sale', 'Sale edit', 'Refund']);

/** The local (Uganda) day of an ISO time or a plain YYYY-MM-DD date */
// 2026-11-17 audit: a record with no date (or one that isn't a date) is '' (before every day) instead of throwing, which
// failed the whole sheet with a 500
export const localDay = (d: string) => { if (/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return String(d); const ms = new Date(d ?? NaN).getTime(); return Number.isFinite(ms) ? new Date(ms + EAT).toISOString().slice(0, 10) : ''; };
const nextDay = (day: string) => new Date(Date.parse(day + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
/** "Thur 22nd Oct", the way the pharmacy's sheet labels a day (so a lookup on the label works) */
export function dayLabel(day: string) {
  const d = new Date(day + 'T00:00:00Z'), n = d.getUTCDate();
  const th = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return `${WEEKDAY[d.getUTCDay()]} ${n}${th} ${MONTH[d.getUTCMonth()]}`;
}

/** Cost of a medicine the pharmacy never changed: the built-in catalog's, worked out as the app does (store.jsx baseProduct) */
export function catalogCost(id: string) {
  const m = /^cat-(\d+)$/.exec(id || '');
  const row: any = m && catalog.rows[Number(m[1]) - 1];
  if (!row) return 0;
  const [, , , price, wholesale, cost] = row;
  return cost || Math.round((wholesale || price) * 0.8);
}

/**
 * Pure (also used by the tests): rows from `from` to `to` (YYYY-MM-DD, Uganda days) out of the pharmacy's movements,
 * batches, products (only stored ones are needed), sales and expenses of those days.
 */
export function dailyStock({ movements, batches, products, sales, expenses, from, to }: any) {
  const P = new Map<any, any>(products.map((p: any) => [p.id, p]));
  const B = new Map<any, any>(batches.map((b: any) => [b.id, b]));
  const productCost = (id: any) => (P.has(id) ? Number(P.get(id).cost) || 0 : catalogCost(id));
  // one lot per batch (or a medicine's stock from before batches), with its cost and expiry
  const lots = new Map<any, any>();
  const lotOf = (m: any) => {
    const k = (m.branchId || 'main') + '|' + (m.batchId || 'lb-' + m.productId);
    let l = lots.get(k);
    if (!l) {
      const b: any = m.batchId ? B.get(m.batchId) : null;
      const gone = m.batchId ? !b : false; // the app shows no batch for it, so it is in no total
      l = { qty: 0, cost: productCost(m.productId) || (b && Number(b.cost)) || 0, expiry: (b ? b.expiry : P.get(m.productId)?.expiry) || '', gone };
      lots.set(k, l);
    }
    return l;
  };
  const valueAt = (day: string | number) => { // closing value of `day`: what the Inventory value shows that evening
    let v = 0;
    for (const l of lots.values()) if (!l.gone && l.qty > 0 && !(l.expiry && l.expiry < day)) v += l.qty * l.cost;
    return v;
  };
  // a medicine whose unit of issue changed (src/packs.ts): its earlier movements count in today's unit, valued at today's
  // cost, and the Unit change movements themselves are then already counted (stock value is unchanged by them)
  const moves = movements.filter((m: any) => m.type !== UNIT_CHANGE).map((m: any) => { const f = unitScaleAt(P.get(m.productId), m.date); return { ...m, qty: f === 1 ? m.qty : (Number(m.qty) || 0) * f, day: localDay(m.date) }; }).sort((a: any, b: any) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let i = 0;
  const apply = (until: string | number) => { while (i < moves.length && moves[i].day <= until) { const m = moves[i++]; lotOf(m).qty += Number(m.qty) || 0; } };
  // stock before the first day
  const before = new Date(Date.parse(from + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  apply(before);
  let opening = valueAt(before);
  const salesBy = new Map<any, any>(), expBy = new Map<any, any>();
  // a sale counts on its own day; a refund takes its money off the day of the refund (Nov 2026), the same day its
  // Refund movement puts the stock back, so each day's Profit matches its Cost of stock sold
  for (const s of sales) {
    const d = localDay(s.date), r = salesBy.get(d) || { total: 0, n: 0 };
    r.total += Number(s.total) || 0; if (!s.returnOf) r.n++; salesBy.set(d, r); // a return of part of a sale (src/returns.ts): negative, on its day
    if (s.status === 'refunded') { const rd = localDay(s.refundedAt || s.date), x = salesBy.get(rd) || { total: 0, n: 0 }; x.total -= Number(s.total) || 0; salesBy.set(rd, x); }
  }
  for (const e of expenses) { const d = localDay(e.date); expBy.set(d, (expBy.get(d) || 0) + (Number(e.amount) || 0)); }
  // 1.42 (review item 9): the money taken each day by how it was paid, so the cash can be checked against Mobile Money,
  // cards and banks, insurers and what was sold on credit. A refund takes its money off the day of the refund.
  const payBy = new Map<any, any>();
  const pay = (d: string, k: string, v: number) => { const r = payBy.get(d) || { cash: 0, momo: 0, card: 0, insurance: 0, credit: 0 }; r[k] += v; payBy.set(d, r); };
  for (const s of sales) {
    const d = localDay(s.date);
    const add = (day: string, f: number) => {
      let taken = 0;
      for (const t of tendersOf(s)) { pay(day, payKind(t), f * t.amount); taken += t.amount; }
      const rest = (Number(s.total) || 0) - taken; // not paid now: billed to an insurer, or owed by the client
      if (Math.abs(rest) > 0.005) pay(day, s.insurance ? 'insurance' : 'credit', f * rest);
    };
    add(d, 1);
    if (s.status === 'refunded') add(localDay(s.refundedAt || s.date), -1);
  }
  const rows = [];
  for (let day = from; day <= to; day = nextDay(day)) {
    let purchases = 0, sold = 0;
    for (let j = i; j < moves.length && moves[j].day === day; j++) {
      const m = moves[j], l = lotOf(m), v = (Number(m.qty) || 0) * l.cost;
      if (l.gone) continue;
      if (PURCHASE.has(m.type)) purchases += v; else if (SOLD.has(m.type)) sold -= v;
    }
    apply(day);
    const closing = valueAt(day);
    const s = salesBy.get(day) || { total: 0, n: 0 };
    const r = (x: number) => Math.round(x);
    rows.push({ date: day, day: dayLabel(day), sales: r(s.total), opening: r(opening), purchases: r(purchases), closing: r(closing), cost: r(sold),
      profit: r(s.total - sold), expenses: r(expBy.get(day) || 0), other: r(opening + purchases - sold - closing), count: s.n,
      ...Object.fromEntries(Object.entries(payBy.get(day) || { cash: 0, momo: 0, card: 0, insurance: 0, credit: 0 }).map(([k, v]) => ['pay_' + k, r(v as number)])) });
    opening = closing;
  }
  return rows;
}

// 1.42: the payment columns come last, so a sheet that reads the earlier columns by position keeps working
const HEAD = ['Date', 'Day', 'Sales', 'Opening stock value', 'Purchases (stock added at cost)', 'Closing stock value', 'Cost of stock sold', 'Profit', 'Expenses', 'Other stock changes', 'Number of sales',
  'Cash', 'Mobile Money', 'Card & bank', 'Insurance', 'On credit'];
const cell = (v: any) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
export const toCsv = (rows: any[]) => [HEAD, ...rows.map((x) => [x.date, x.day, x.sales, x.opening, x.purchases, x.closing, x.cost, x.profit, x.expenses, x.other, x.count, x.pay_cash, x.pay_momo, x.pay_card, x.pay_insurance, x.pay_credit])].map((r) => r.map(cell).join(',')).join('\n') + '\n';

/** Which column of the sheet a tender goes in, by the payment method's type and name (Settings → Payment methods) */
export const payKind = (t: { method: string, type: string }) => (t.type === 'cash' || /^cash$/i.test(t.method) ? 'cash'
  : t.type === 'momo' || /mobile|momo|mtn|airtel/i.test(t.method) ? 'momo' : /insur/i.test(t.method) ? 'insurance' : 'card');

/** Read one pharmacy's records from the cloud and build the rows for the last `days` days up to today (Uganda) */
export async function dailyStockFor(db: any, tenant: any, { days = 62, today = localDay(new Date().toISOString()) }: Record<string, any> = {}) {
  const from = new Date(Date.parse(today + 'T00:00:00Z') - (days - 1) * 864e5).toISOString().slice(0, 10);
  const startIso = new Date(Date.parse(from + 'T00:00:00Z') - EAT).toISOString();
  const all = (t: string) => db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0").bind(tenant, t).all();
  const since = (t: string, field: string, value: string) => db.prepare(`SELECT rec FROM records WHERE tenant = ?1 AND t = ?2 AND deleted = 0 AND json_extract(rec, '$.${field}') >= ?3`).bind(tenant, t, value).all();
  // the period's sales, and earlier sales refunded in the period (their refund lands on a day of the sheet)
  const sales = db.prepare("SELECT rec FROM records WHERE tenant = ?1 AND t = 'sales' AND deleted = 0 AND (json_extract(rec, '$.date') >= ?2 OR json_extract(rec, '$.refundedAt') >= ?2)").bind(tenant, startIso).all();
  const [mv, bt, pr, sl, ex] = await Promise.all([all('movements'), all('batches'), all('products'), sales, since('expenses', 'date', from)]);
  const parse = (r: any) => (r.results || []).map((x: any) => { try { return JSON.parse(x.rec); } catch { return null; } }).filter(Boolean);
  return dailyStock({ movements: parse(mv), batches: parse(bt), products: parse(pr), sales: parse(sl), expenses: parse(ex), from, to: today });
}

/**
 * The sheet's CSV, kept in R2 until anything of the pharmacy changes (1.42 item 26). Google Sheets asks again every
 * hour or so, and the sheet's own refresh (every 15 minutes) asks more; most of those asks find nothing new, so they get
 * the kept copy instead of re-reading every movement, batch and sale. The stamp is the pharmacy's newest change (its
 * highest seq), its restore epoch, the Uganda day (a new day adds a row) and the sheet's columns; any of them moving
 * rebuilds it. Only a copy of figures the cloud already holds: no pharmacy record is written.
 */
export async function dailyStockCsv(env: any, tenant: string, days: number, { epoch = '0', today = localDay(new Date().toISOString()) }: Record<string, any> = {}) {
  const top: any = await env.DB.prepare('SELECT MAX(seq) AS s FROM records WHERE tenant = ?1').bind(tenant).first();
  const stamp = [top?.s ?? 0, epoch, today, HEAD.length].join(':');
  const key = `dailystock/${tenant}/${days}.csv`;
  if (env.APPS) {
    try {
      const kept = await env.APPS.get(key);
      if (kept && kept.customMetadata?.stamp === stamp) return { csv: await kept.text(), kept: true };
    } catch { /* rebuild below */ }
  }
  const csv = toCsv(await dailyStockFor(env.DB, tenant, { days, today }));
  if (env.APPS) await env.APPS.put(key, csv, { httpMetadata: { contentType: 'text/csv; charset=utf-8' }, customMetadata: { stamp } }).catch(() => {});
  return { csv, kept: false };
}
