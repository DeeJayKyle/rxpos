// Price change history (1.57): one `priceChanges` record per price that changes on a medicine: who, when, from what to
// what, and on which page. Every change of a saved medicine is seen in one place (store.tsx put / putMany), so no screen
// can forget to note it. The record says what happened; it never changes a price itself.
//   { id, date, productId, name, k: 'price' | 'wholesale' | 'cost', from, to, by, how, branchId }
export const PRICE_KEYS = ['price', 'wholesale', 'cost'] as const;
export const PRICE_WORDS: Record<string, string> = { price: 'Retail', wholesale: 'Wholesale', cost: 'Cost' };

type Change = { productId: string; name: string; k: string; from: number; to: number };
const waiting = new WeakMap<object, Change[]>();
const MOST = 2000; // one action never notes more than this (an import of a whole price list)
const num = (v: unknown) => Number(v) || 0;

/** The prices that differ between a medicine as it was and as it is saved. A price set for the first time is not a change. */
export function priceDiff(before: any, after: any): Change[] {
  if (!before || !after) return [];
  return PRICE_KEYS.filter((k) => num(before[k]) > 0 && Math.abs(num(before[k]) - num(after[k])) > 1e-9)
    .map((k) => ({ productId: after.id, name: after.name || before.name || '', k, from: num(before[k]), to: num(after[k]) }));
}
/** store.put: remember what changed on this draft of the pharmacy */
export function notePrices(d: object, before: any, after: any) {
  const c = priceDiff(before, after);
  if (!c.length) return;
  const list = waiting.get(d) || [];
  if (!list.length) waiting.set(d, list);
  if (list.length < MOST) list.push(...c);
}
/** store.update: what changed on this draft, one line per medicine and price (from the first value to the last) */
export function takePrices(d: object): Change[] {
  const list = waiting.get(d) || [];
  waiting.delete(d);
  const by = new Map<string, Change>();
  for (const c of list) { const key = c.productId + '|' + c.k, was = by.get(key); by.set(key, was ? { ...c, from: was.from } : c); }
  return [...by.values()].filter((c) => Math.abs(c.from - c.to) > 1e-9);
}
const PAGES: Record<string, string> = { 'add-stock': 'Receiving stock', purchases: 'Purchase History', inventory: 'Medicines', medicines: 'Medicines', 'quick-edit': 'Edit prices', branches: 'Branches' };
/** Where the change was made, in words, from the address of the page */
export function howOf(hash: string) {
  const page = String(hash || '').replace(/^#?\/?/, '').split(/[/?]/)[0];
  return PAGES[page] || (page ? page.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'RxPOS');
}

/** A price a person typed, rounded to the pharmacy's step when it asked for that (Settings: also round typed prices).
 *  To the nearest step, but never to nothing and never below cost when the typed price was not. */
export function typedPrice(value: unknown, settings: any = {}, cost: unknown = 0): number {
  const v = num(value), step = num(settings.priceRound);
  if (!(v > 0) || !settings.roundTyped || !(step > 1)) return v;
  let r = Math.max(step, Math.round(v / step) * step);
  const c = num(cost);
  if (r < c && v >= c) r = Math.ceil(c / step) * step;
  return r;
}
