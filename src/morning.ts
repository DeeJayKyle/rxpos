// The morning checklist (16 Dec 2026): the dashboard's "Needs a look" also says what a pharmacy that keeps these
// habits has not done yet today. Only habits the branch already keeps are checked (a pharmacy that never logs the
// fridge or never closes a day is not nagged about it).

const branchOf = (r: any) => r?.branchId || 'main';

/** Medicines the branch normally stocks (a reorder level) that have none left */
export const outOfStock = (products: any[]) => products.filter((p) => p && !p.deleted && (p.stock ?? 0) <= 0 && (p.reorder ?? 0) > 0);

/** No fridge or room reading today, for a branch that has logged readings before */
export function tempsMissing(tempLogs: any[], branchId: string, day: string, dayOf: (s: any) => string) {
  const mine = (tempLogs || []).filter((r) => branchOf(r) === branchId);
  return mine.length > 0 && !mine.some((r) => dayOf(r.at) === day);
}

/** Yesterday had sales but is not closed, for a branch that closes its days */
export function yesterdayOpen(dayCloses: any[], sales: any[], branchId: string, yesterday: string, dayOf: (s: any) => string) {
  const closes = (dayCloses || []).filter((c) => branchOf(c) === branchId);
  if (!closes.length) return false;
  if (closes.some((c) => (c.day === yesterday || c.day === yesterday.slice(0, 7)) && c.open === false)) return false;
  return (sales || []).some((s) => branchOf(s) === branchId && s.status !== 'refunded' && dayOf(s.date) === yesterday);
}

/** Expiry by month (16 Dec 2026): the value at cost and the batches that expire in each of the next [n] months,
 *  starting with this one. batches: { expiry 'YYYY-MM[-DD]', qty, cost?, p: { cost } } still in stock. */
export function expiryByMonth(batches: any[], from = new Date(), n = 12) {
  const months = Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(from.getFullYear(), from.getMonth() + i, 1));
    return { ym: d.toISOString().slice(0, 7), y: d.getUTCFullYear(), m: d.getUTCMonth(), value: 0, batches: 0 };
  });
  const at = new Map(months.map((x) => [x.ym, x]));
  for (const b of batches || []) {
    const slot = at.get(String(b.expiry || '').slice(0, 7));
    if (!slot || !(b.qty > 0)) continue;
    slot.value += b.qty * (b.cost || b.p?.cost || 0); slot.batches++;
  }
  return months;
}
