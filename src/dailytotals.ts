// 1.47 fast reports: the Daily sales chart in one pass over the sales. Before, each day of the range scanned every
// sale again (a year's report: 366 scans of the whole year), which made a busy pharmacy's yearly report stall.
import { dayOf, localDate } from './dates.ts';

/** The sales total of each day from `from` to `to` (YYYY-MM-DD, at most 366 days), as the chart wants them */
export function dailyTotals(sales: any[], from: string, to: string) {
  const byDay = new Map<string, number>();
  for (const s of sales) { const k = dayOf(s.date); byDay.set(k, (byDay.get(k) || 0) + (Number(s.total) || 0)); }
  const days: { label: string; values: number[] }[] = [];
  for (let d = new Date(from); d <= new Date(to) && days.length < 366; d = new Date(d.getTime() + 864e5)) {
    const key = localDate(d);
    days.push({ label: key, values: [byDay.get(key) || 0] });
  }
  return days;
}
