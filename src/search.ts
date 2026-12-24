// Medicine search for the POS: every word typed must appear somewhere in the medicine's brand, generic name,
// form, category, strength or barcode. Matching ignores case, accents, punctuation and common spelling variants
// (amoxycillin / amoxicillin, sulphate / sulfate, paediatric / pediatric, "500 mg" / "500mg"), so staff find a
// medicine however it was typed in. Pure functions, so the index is built once per product list and checked in tests.

import { fold, searchKey } from './fold.ts';

export { fold, searchKey };

/** Medicines matching the query, best first: name starts with it, then a word starts with it, then anywhere; in stock first within each */
export function searchProducts(list: any, query: any, keyOf = searchKey) {
  const q = fold(query);
  if (!q) return list;
  const words = q.split(' ');
  const out: [number, any][] = [];
  for (const p of list) {
    const key = keyOf(p);
    if (!words.every((w: any) => key.includes(w))) continue;
    const name = fold(p.name);
    const rank = name.startsWith(q) ? 0 : (' ' + key).includes(' ' + words[0]) ? 1 : 2;
    out.push([rank, p]);
  }
  return out.sort((a, b) => a[0] - b[0] || (b[1].stock > 0 as any) - (a[1].stock > 0 as any)).map((x) => x[1]);
}

/**
 * Work the search keys out in the background, a slice at a time while the device is idle, so the till's first
 * search (and opening the till) doesn't have to fold thousands of medicine names first.
 */
export function warmSearchKeys(list: any) {
  if (typeof window === 'undefined' || !window.requestIdleCallback) return () => {};
  let i = 0, id = 0;
  const step = (deadline: any) => {
    while (i < list.length && deadline.timeRemaining() > 4) { const p = list[i++]; searchKey(p); fold(p.name); } // the key, and the name the results are ranked by
    if (i < list.length) id = requestIdleCallback(step);
  };
  id = requestIdleCallback(step, { timeout: 5000 });
  return () => cancelIdleCallback(id);
}
