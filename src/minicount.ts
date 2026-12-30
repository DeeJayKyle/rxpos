// The daily mini stock count (1.57): about ten medicines a day, chosen by the app, counted by a person. Fast sellers and
// costly stock come first, and a medicine counted lately waits its turn, so over some weeks everything that matters is
// counted without closing the pharmacy. It is an ordinary stock count (src/pages/StockCount.tsx): nothing changes in
// stock until someone allowed to posts it. Pure.
export const MINI_SIZE = 10;
const REST_DAYS = 30; // not asked again within this many days while others are due
const num = (v: unknown) => Number(v) || 0;

/** How many a day (Settings → Stock controls); 0 switches it off */
export const miniSize = (s: any) => { const v = s?.miniCount; return v === '' || v == null || !Number.isFinite(Number(v)) ? MINI_SIZE : Math.max(0, Math.min(50, Math.round(Number(v)))); };
/** One a day per branch: the same id on every device, so two tills starting it work on the same list */
export const miniId = (branchId: string, day: string) => `mini-${branchId}-${day}`;

/** productId → when it was last counted at this branch */
export function lastCounted(countItems: any[], branchId: string) {
  const m = new Map<string, string>();
  for (const i of countItems || []) if ((i.branchId || 'main') === branchId && String(i.at || '') > (m.get(i.productId) || '')) m.set(i.productId, String(i.at));
  return m;
}

/**
 * Today's medicines. products: this branch's, with `stock`; sold: productId → units sold lately; value: the stock's
 * worth at cost. Half the weight is how fast it sells, half what is tied up in it.
 */
export function pickMini(products: any[], { sold, value, counted, today, size = MINI_SIZE }: { sold: Map<string, number>; value: (p: any) => number; counted: Map<string, string>; today: string; size?: number }) {
  const list = (products || []).filter((p) => num(p.stock) > 0 && !p.kit);
  const rank = (of: (p: any) => number) => { const s = list.slice().sort((a, b) => of(b) - of(a)); return new Map(s.map((p, i) => [p.id, of(p) > 0 ? 1 - i / s.length : 0])); };
  const fast = rank((p) => num(sold.get(p.id))), costly = rank(value);
  const rested = new Date(Date.parse(today + 'T00:00:00Z') - REST_DAYS * 864e5).toISOString().slice(0, 10);
  const score = (p: any) => (fast.get(p.id) || 0) + (costly.get(p.id) || 0);
  const at = (p: any) => String(counted.get(p.id) || '').slice(0, 10);
  const due = list.filter((p) => at(p) < rested).sort((a, b) => score(b) - score(a) || String(a.name).localeCompare(String(b.name)));
  const rest = list.filter((p) => at(p) >= rested).sort((a, b) => at(a).localeCompare(at(b)) || score(b) - score(a));
  return [...due, ...rest].slice(0, size);
}
