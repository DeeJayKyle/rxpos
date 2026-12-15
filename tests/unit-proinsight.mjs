// RxPos Pro's medicine insights (src/proinsight.ts) and look helpers (src/prolook.ts).
//   node unit-proinsight.mjs
import { expiryLine, marginOf, priceTrend, expiryOffer } from '../src/proinsight.ts';
import { inHours, daypart, scheduledTheme, lookForUser, staffColours, formColour } from '../src/prolook.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' && !ok ? '  ' + String(x) : ''}`); };
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10); };

const line = expiryLine([{ id: 'a', qty: 5, expiry: day(400) }, { id: 'b', qty: 2, expiry: day(20) }, { id: 'c', qty: 0, expiry: day(10) }, { id: 'd', qty: 3, expiry: day(-3) }]);
check('expiry line: empty batches left out, soonest first', line.map((b) => b.id).join() === 'd,b,a', line.map((b) => b.id));
check('expiry line: expired is red, under 90 days amber, the rest green', line.map((b) => b.tone).join() === 'out,low,ok');
check('expiry line: past a year sits at the end', line[2].at === 1 && line[0].at === 0);

check('margin: worked on the selling price', marginOf({ price: 1000, cost: 800 }).pct === 20);
check('margin: under 15% is thin', marginOf({ price: 1000, cost: 900 }).thin && !marginOf({ price: 1000, cost: 800 }).thin);
check('margin: below cost is a loss', marginOf({ price: 900, cost: 1000 }).loss);
check('margin: needs both figures', marginOf({ price: 1000 }) === null);

const pur = [{ date: '2026-03-01', supplierName: 'A', items: [{ productId: 'p', cost: 100 }] }, { date: '2026-01-01', supplierName: 'B', items: [{ productId: 'p', cost: 80 }, { productId: 'q', cost: 5 }] }, { date: '2026-05-01', supplierName: 'A', items: [{ productId: 'p', cost: 120 }] }];
const t = priceTrend(pur, 'p');
check('price trend: invoices oldest first, this medicine only', t.points.map((x) => x.cost).join() === '80,100,120');
check('price trend: change from first to last', t.change === 50);
check('price trend: none without invoices', priceTrend(pur, 'zz') === null);

const p = { price: 1000, cost: 700 };
const o = expiryOffer(p, [{ id: 'x', qty: 50, expiry: day(20), batch: 'B1' }], 0.5);
check('near-expiry idea: offered when stock will not sell in time', o && o.pct === 25 && o.price === 750 && o.batch === 'B1', JSON.stringify(o));
check('near-expiry idea: never below cost', expiryOffer({ price: 1000, cost: 950 }, [{ id: 'x', qty: 50, expiry: day(20) }], 0).price === 950);
check('near-expiry idea: none when it sells out first', expiryOffer(p, [{ id: 'x', qty: 5, expiry: day(20) }], 1) === null);
check('near-expiry idea: none far from expiry', expiryOffer(p, [{ id: 'x', qty: 50, expiry: day(200) }], 0) === null);

check('dark hours span midnight', inHours(new Date(2026, 0, 1, 23, 0), '19:00', '07:00') && inHours(new Date(2026, 0, 1, 6, 0), '19:00', '07:00') && !inHours(new Date(2026, 0, 1, 12, 0), '19:00', '07:00'));
check('day parts', daypart(new Date(2026, 0, 1, 9)) === 'morning' && daypart(new Date(2026, 0, 1, 14)) === 'afternoon' && daypart(new Date(2026, 0, 1, 20)) === 'evening');
check('look schedule off gives nothing', !scheduledTheme({ schedule: { on: false } }, new Date(), ['pro']));
check('a person\'s look beats the role\'s', lookForUser({ role: 'cashier', look: { theme: 'x' } }, { lookByRole: { cashier: 'y' } }) === 'x' && lookForUser({ role: 'cashier' }, { lookByRole: { cashier: 'y' } }) === 'y');
const c1 = staffColours('Amina'), c2 = staffColours('Amina');
check('staff colours are the same each time', JSON.stringify(c1) === JSON.stringify(c2));
check('form colours: tablets and syrups differ', formColour('Tablets') && formColour('Syrup') && formColour('Tablets') !== formColour('Syrup'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
