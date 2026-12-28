// A second look at a date or an amount that is probably a slip (2026-12 audit: an expense dated 1990, one of
// 999,999,999,999 and a payment far above the debt were all saved without a word). Each returns '' or the question to ask;
// nothing is refused, because a real figure can be unusual. `dateWarning` is for money already spent or received.
import { today } from './dates.ts';

export function dateWarning(v: any, now = today()) {
  const d = String(v || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  if (d > now) return 'The date is in the future.';
  const yearAgo = `${Number(now.slice(0, 4)) - 1}${now.slice(4)}`;
  return d < yearAgo ? 'The date is more than a year ago.' : '';
}

/** `others`: amounts already recorded of the same kind. Unusual: over 20 times the largest of at least five, or a billion */
export function amountWarning(v: any, others: any[] = [], fmt: (n: any) => string = String) {
  const n = Number(String(v ?? '').replace(/,/g, '')) || 0;
  if (n >= 1e9) return `${fmt(n)} is a very large amount.`;
  const seen = others.map(Number).filter((x) => x > 0);
  const most = seen.reduce((a, x) => Math.max(a, x), 0);
  return seen.length >= 5 && n > most * 20 ? `${fmt(n)} is far above the largest recorded before (${fmt(most)}).` : '';
}

/** The record this one repeats: the same name (whatever its capitals, spaces and dots) or the same phone; '' when none */
const plain = (v: any) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (v: any) => String(v || '').replace(/\D/g, '').slice(-9);
export function sameName(name: any, id: any, list: any[], what: string) {
  const n = plain(name), hit = n && list.find((x) => x.id !== id && plain(x.name) === n);
  return hit ? `${what} “${hit.name}” is already in the list.` : '';
}
export function samePhone(phone: any, id: any, list: any[]) {
  const n = digits(phone), hit = n.length === 9 && list.find((x) => x.id !== id && digits(x.phone) === n);
  return hit ? `${hit.name} already has this phone number.` : '';
}

/** A payment above what is owed */
export const overpaid = (v: any, owed: any) => Math.max(0, (Number(v) || 0) - Math.max(0, Number(owed) || 0));

/** A cash sale to confirm: at or above the pharmacy's amount (0 = never) with no cash amount typed */
export const LARGE_CASH = 5000000;
export const largeCash = (total: any, settings: any) => { const line = Number(settings?.cashConfirmAbove ?? LARGE_CASH) || 0; return line > 0 && Number(total) >= line; };
