// RxPos Pro's medicine insights, worked out from records RxPOS already keeps (nothing is saved by these):
//   expiryLine   where each batch's expiry falls on the next twelve months (the expiry timeline)
//   marginOf     the medicine's margin on its current cost and price, and whether it is thin (margin watch)
//   priceTrend   what each supplier charged per unit, invoice by invoice (supplier price trend)
//   expiryOffer  a suggested price for stock that would otherwise expire on the shelf; only a person can approve it
import { daysUntil } from './dates.ts';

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
