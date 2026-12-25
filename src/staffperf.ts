// Staff performance (16 Dec 2026, Reports → Sales → By staff): for each person who sold in the period, the sales, the
// discounts they gave, the sales refunded and the sales changed after the fact; a figure well above the pharmacy's
// own rate is flagged for a look (not an accusation: a manager may have asked for it).

import { soldBy } from './deskon.ts';

export type StaffRow = { name: string; n: number; total: number; discount: number; discountRate: number; refunds: number; refundValue: number; edited: number; flags: string[] };

const MIN_SALES = 5; // fewer sales than this: too few to compare

/** sales: every sale in the period and branch, refunded ones included (status 'refunded'); returns of part of a sale
 *  (returnOf) are left out of the counts */
export function staffPerformance(sales: any[]): StaffRow[] {
  const by = new Map<string, StaffRow>();
  const row = (name: string) => by.get(name) || by.set(name, { name, n: 0, total: 0, discount: 0, discountRate: 0, refunds: 0, refundValue: 0, edited: 0, flags: [] }).get(name)!;
  for (const s of sales || []) {
    if (!s || s.returnOf) continue;
    const r = row(String(soldBy(s) || 'Unknown').trim() || 'Unknown');
    r.n++;
    if (s.status === 'refunded') { r.refunds++; r.refundValue += Number(s.total) || 0; } else r.total += Number(s.total) || 0;
    r.discount += Number(s.discount) || 0;
    if (Array.isArray(s.edits) && s.edits.length) r.edited++;
  }
  const rows = [...by.values()];
  for (const r of rows) r.discountRate = r.total + r.discount > 0 ? r.discount / (r.total + r.discount) : 0;
  const all = rows.reduce((a, r) => ({ n: a.n + r.n, total: a.total + r.total, discount: a.discount + r.discount, refunds: a.refunds + r.refunds, edited: a.edited + r.edited }), { n: 0, total: 0, discount: 0, refunds: 0, edited: 0 });
  const dRate = all.total + all.discount > 0 ? all.discount / (all.total + all.discount) : 0;
  const rRate = all.n ? all.refunds / all.n : 0, eRate = all.n ? all.edited / all.n : 0;
  for (const r of rows) {
    if (r.n < MIN_SALES || rows.length < 2) continue;
    if (r.discountRate >= 0.05 && r.discountRate >= dRate * 2) r.flags.push(`discounts ${Math.round(r.discountRate * 100)}% of sales (pharmacy ${Math.round(dRate * 100)}%)`);
    if (r.refunds >= 2 && r.refunds / r.n >= rRate * 2) r.flags.push(`${r.refunds} refunds in ${r.n} sales`);
    if (r.edited >= 3 && r.edited / r.n >= eRate * 2) r.flags.push(`${r.edited} sales changed afterwards`);
  }
  return rows.sort((a, b) => b.total - a.total);
}
