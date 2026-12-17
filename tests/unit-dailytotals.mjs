// 1.47 fast reports (src/dailytotals.ts): the Daily sales chart in one pass; the same figures as the old way (each day
// scanning every sale), and a year of a busy pharmacy's sales in well under a second.   node unit-dailytotals.mjs
import assert from 'node:assert/strict';
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('PASS ', name); };
const { dailyTotals } = await import('../src/dailytotals.ts');
const { dayOf, localDate } = await import('../src/dates.ts');
const old = (sales, from, to) => {
  const days = [];
  for (let d = new Date(from); d <= new Date(to) && days.length < 366; d = new Date(d.getTime() + 864e5)) {
    const key = localDate(d);
    days.push({ label: key, values: [sales.filter((s) => dayOf(s.date) === key).reduce((a, s) => a + s.total, 0)] });
  }
  return days;
};
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const at = (day, h) => new Date(`${day}T${String(h).padStart(2, '0')}:15:00`).toISOString();
const sales = [];
for (let i = 0; i < 2000; i++) { const d = localDate(new Date(2026, 0, 1 + Math.floor(rnd() * 400))); sales.push({ date: rnd() < 0.5 ? d : at(d, Math.floor(rnd() * 24)), total: Math.round(rnd() * 50000) - (rnd() < 0.05 ? 60000 : 0) }); }

await ok('the same daily figures as before, a month', () => assert.deepEqual(dailyTotals(sales, '2026-03-01', '2026-03-31'), old(sales, '2026-03-01', '2026-03-31')));
await ok('the same daily figures as before, a year (returns as negative sales included)', () => assert.deepEqual(dailyTotals(sales, '2026-01-01', '2026-12-31'), old(sales, '2026-01-01', '2026-12-31')));
await ok('one day: that day only', () => { const r = dailyTotals(sales, '2026-02-10', '2026-02-10'); assert.equal(r.length, 1); assert.deepEqual(r, old(sales, '2026-02-10', '2026-02-10')); });
await ok('a day with no sales shows 0', () => assert.deepEqual(dailyTotals([], '2026-05-01', '2026-05-03').map((d) => d.values[0]), [0, 0, 0]));
await ok('at most 366 days', () => assert.equal(dailyTotals(sales, '2024-01-01', '2026-12-31').length, 366));
await ok('a year of 100,000 sales in under a second', () => {
  const big = []; for (let i = 0; i < 100000; i++) big.push({ date: at(localDate(new Date(2026, 0, 1 + (i % 365))), i % 24), total: 1000 });
  const t0 = performance.now(); const r = dailyTotals(big, '2026-01-01', '2026-12-31'); const ms = performance.now() - t0;
  assert.equal(r.reduce((a, d) => a + d.values[0], 0), 100000 * 1000);
  assert.ok(ms < 1000, `took ${Math.round(ms)} ms`);
});
console.log(`\n${passed} passed, 0 failed`);
