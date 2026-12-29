// Weekly summary → WhatsApp (16 Dec 2026)
import { formatDate } from './dateformat.ts';
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : a ? 100 : 0);

/** The week in a few lines, for WhatsApp (16 Dec 2026): sales and profit against the week before, the best sellers,
 *  the stock value and what expires soon */
export function weeklyText(w: any, { fmt, pharmacy, stock, expiring }: { fmt: (n: number) => string; pharmacy?: string; stock?: number | null; expiring?: number }) {
  const ch = (a: number, b: number) => (b ? ` (${a >= b ? '+' : ''}${Math.round(pct(a, b))}% on the week before)` : '');
  return [
    `${pharmacy || 'RxPOS'} · week ${formatDate(w.start)} to ${formatDate(w.end)}`,
    `Sales: ${fmt(w.total)}${ch(w.total, w.prevTotal)}, ${w.count} transaction${w.count === 1 ? '' : 's'}`,
    `Profit: ${fmt(w.profit)}${ch(w.profit, w.prevProfit)}`,
    w.top.length ? `Top medicines: ${w.top.slice(0, 3).map((x: any) => x.name).join(', ')}` : '',
    stock != null ? `Stock value at cost: ${fmt(stock)}` : '',
    expiring ? `Expiring within the warning period: ${expiring} batch${expiring === 1 ? '' : 'es'}` : '',
  ].filter(Boolean).join('\n');
}

