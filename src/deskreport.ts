// The Cashier desk's figures (1.56): how long customers waited to pay, tokens nobody paid, medicine paid for and not
// collected. Read from the sales (sale.desk) and the tokens still kept (src/cashierdesk.ts oldTokens). Pure.
import { deskSales, isExpired } from './cashierdesk.ts';
const main = (b: any) => b || 'main';
const mins = (from: any, to: any) => { const m = (Date.parse(to) - Date.parse(from)) / 60000; return Number.isFinite(m) && m >= 0 ? m : null; };
export const LONG_WAIT = 10; // minutes

/** `from`: ISO time · → { paid, average, longest, slow, byCashier, unpaid, unpaidValue, collect, collectAverage } */
export function deskReport(db: any, branchId: any, from: string, at = Date.now()) {
  const here = (r: any) => main(r.branchId) === main(branchId);
  const tokens = new Map<string, any>((db.drafts || []).filter((d: any) => d?.kind === 'desk' && here(d)).map((d: any) => [String(d.id), d]));
  const sales = deskSales(db.sales), who = new Map<string, { cashier: string; paid: number; total: number; mins: number; n: number }>();
  const waits: number[] = [], given: number[] = [], collect: any[] = [];
  let paid = 0;
  for (const [id, s] of sales) {
    if (!here(s)) continue;
    const t = tokens.get(id);
    if (s.status !== 'refunded' && t && t.status !== 'handed') collect.push({ id, token: s.desk.token, sale: s, mins: mins(s.date, new Date(at).toISOString()) || 0 });
    if (String(s.date) < from) continue;
    paid++;
    const w = mins(s.desk.sentAt, s.date), k = s.cashier || '—';
    const c = who.get(k) || who.set(k, { cashier: k, paid: 0, total: 0, mins: 0, n: 0 }).get(k)!;
    c.paid++; c.total += s.status === 'refunded' ? 0 : Number(s.total) || 0;
    if (w != null) { waits.push(w); c.mins += w; c.n++; }
    const g = t?.handedAt ? mins(s.date, t.handedAt) : null;
    if (g != null) given.push(g);
  }
  const unpaid = [...tokens.values()].filter((t) => !sales.has(String(t.id)) && ['waiting', 'returned'].includes(t.status) && isExpired(t, at) && String(t.sentAt) >= from)
    .sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
  const avg = (l: number[]) => (l.length ? l.reduce((a, x) => a + x, 0) / l.length : null);
  return { paid, average: avg(waits), longest: waits.length ? waits.reduce((a, x) => Math.max(a, x), 0) : null, slow: waits.filter((w) => w > LONG_WAIT).length,
    byCashier: [...who.values()].map((c) => ({ ...c, average: c.n ? c.mins / c.n : null })).sort((a, b) => b.paid - a.paid),
    unpaid, unpaidValue: unpaid.reduce((a, t) => a + (Number(t.total) || 0), 0), collect: collect.sort((a, b) => b.mins - a.mins), collectAverage: avg(given) };
}
export const minutesText = (m: number | null) => (m == null ? '—' : m < 1 ? 'under a minute' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.floor(m / 1440)} day${m >= 2880 ? 's' : ''}`);
