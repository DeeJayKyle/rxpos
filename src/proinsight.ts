// RxPos Pro's medicine insights, worked out from records RxPOS already keeps (nothing is saved by these):
//   expiryLine   where each batch's expiry falls on the next twelve months (the expiry timeline)
//   marginOf     the medicine's margin on its current cost and price, and whether it is thin (margin watch)
//   priceTrend   what each supplier charged per unit, invoice by invoice (supplier price trend)
//   expiryOffer  a suggested price for stock that would otherwise expire on the shelf; only a person can approve it
import { soldBy } from './deskon.ts';
import { daysUntil } from './dates.ts';
import { unitsUsed } from './kits.ts';

export const THIN_MARGIN = 15; // % of the selling price

export function expiryLine(batches: any[], horizon = 365) {
  return (batches || []).filter((b) => Number(b.qty) > 0 && b.expiry).map((b) => {
    const days = daysUntil(b.expiry);
    return { id: b.id, batch: b.batch || '', expiry: b.expiry, qty: Number(b.qty), days,
      at: Math.max(0, Math.min(1, days / horizon)), tone: days < 0 ? 'out' : days <= 90 ? 'low' : 'ok' };
  }).sort((a, b) => a.days - b.days);
}

export function marginOf(p: any) {
  const price = Number(p?.price) || 0, cost = Number(p?.cost) || 0;
  if (!price || !cost) return null;
  const pct = Math.round(((price - cost) / price) * 1000) / 10;
  return { pct, each: price - cost, thin: pct < THIN_MARGIN, loss: price < cost };
}

/** Unit cost per invoice for one medicine, oldest first, with the change from the first to the last */
export function priceTrend(purchases: any[], productId: string, last = 8) {
  const pts: any[] = [];
  for (const pu of purchases || []) for (const it of pu.items || []) {
    if (it.productId !== productId || !(Number(it.cost) > 0)) continue;
    pts.push({ date: pu.date || '', cost: Number(it.cost), supplier: pu.supplierName || '' });
  }
  pts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const shown = pts.slice(-last);
  if (!shown.length) return null;
  const first = shown[0].cost, end = shown[shown.length - 1].cost;
  return { points: shown, change: first ? Math.round(((end - first) / first) * 1000) / 10 : 0, min: Math.min(...shown.map((x) => x.cost)), max: Math.max(...shown.map((x) => x.cost)) };
}

/** Units of a medicine sold a day over the last `days` days at this branch, kits' contents included (as on Reorder) */
export function soldPerDay(sales: any[], productId: string, { days = 30, branchId = 'main', now = Date.now() }: { days?: number; branchId?: string; now?: number } = {}) {
  const since = now - days * 864e5; let n = 0;
  for (const s of sales || []) {
    if (s.status === 'refunded' || (s.branchId || 'main') !== branchId || new Date(s.date || 0).getTime() < since) continue;
    for (const [id, qty] of (s.items || []).flatMap(unitsUsed)) if (id === productId) n += Number(qty) || 0;
  }
  return Math.max(0, n) / days;
}

/** A suggested price for stock expiring within `days` that will not sell out at the usual pace; never below cost */
export function expiryOffer(p: any, batches: any[], soldPerDay: number, days = 60) {
  const soon = expiryLine(batches).filter((b) => b.days >= 0 && b.days <= days);
  if (!soon.length || !(Number(p?.price) > 0)) return null;
  const qty = soon.reduce((a, b) => a + b.qty, 0);
  const willSell = Math.floor((soldPerDay || 0) * soon[0].days);
  if (willSell >= qty) return null;
  const pct = soon[0].days <= 30 ? 25 : 15;
  const price = Math.max(Number(p.cost) || 0, Math.round(Number(p.price) * (1 - pct / 100)));
  if (price >= Number(p.price)) return null;
  return { pct, price, qty: qty - willSell, batch: soon[0].batch, until: soon[0].expiry };
}

const dayKey = (v: any) => { const d = new Date(v); return isNaN(+d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Sales by staff for one day (refunds left out), best first, each with its share of the leader's total */
export function staffBoard(sales: any[], day: string, branchId?: string) {
  const m = new Map<string, { name: string; total: number; n: number }>();
  for (const s of sales || []) {
    if (s.status === 'refunded' || s.returnOf || dayKey(s.date) !== day || (branchId && (s.branchId || 'main') !== branchId)) continue;
    const k = soldBy(s) || 'Unknown'; const r = m.get(k) || { name: k, total: 0, n: 0 };
    r.total += Number(s.total) || 0; r.n++; m.set(k, r);
  }
  const rows = [...m.values()].sort((a, b) => b.total - a.total);
  const top = rows[0]?.total || 0;
  return rows.map((r, i) => ({ ...r, share: top ? r.total / top : 0, leader: i === 0 && top > 0 }));
}

export const isMomo = (s: any) => !!s?.momo || (s?.payments || []).some((p: any) => p.type === 'momo' || /momo|mobile|airtel/i.test(p.method || '')) || /momo|mobile|airtel/i.test(s?.payment || '');

/** The day's Mobile Money sales, sorted for matching against the network's statement */
export function momoCheck(sales: any[], day: string) {
  const list = (sales || []).filter((s) => s.status !== 'refunded' && dayKey(s.date) === day && isMomo(s));
  const confirmed = list.filter((s) => s.momo?.confirmed), typed = list.filter((s) => !s.momo?.confirmed && s.momo?.txid), noRef = list.filter((s) => !s.momo?.txid);
  const sum = (a: any[]) => a.reduce((x, s) => x + (Number(s.total) || 0), 0);
  return { n: list.length, total: sum(list), confirmed: confirmed.length, typed: typed.length, noRef: noRef.length, toCheck: [...typed, ...noRef] };
}

/** Who opened a shift today: still in, or gone home */
export function whoIsIn(shifts: any[], day: string, branchId?: string) {
  const seen = new Map<string, any>();
  for (const s of (shifts || []).filter((x) => dayKey(x.openedAt) === day && (!branchId || (x.branchId || 'main') === branchId)).sort((a, b) => String(a.openedAt).localeCompare(String(b.openedAt)))) {
    seen.set(s.user || '?', { name: s.user || '?', since: s.openedAt, in: !s.closedAt, left: s.closedAt || null });
  }
  return [...seen.values()].sort((a, b) => Number(b.in) - Number(a.in) || String(a.since).localeCompare(String(b.since)));
}
