// The morning checklist, expiry by month, supplier price alerts and staff performance (16 Dec 2026): the rules behind
// the dashboard's "Needs a look", Expiry's month strip, Add Stock's cost warning and Reports → Staff.
import { costUp, deliveryReview } from '../src/deliverychecks.ts';
import { staffPerformance } from '../src/staffperf.ts';
import { weeklyText } from '../src/weeklytext.ts';
import { outOfStock, tempsMissing, yesterdayOpen, expiryByMonth } from '../src/morning.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + x : ''}`); };
const dayOf = (s) => String(s).slice(0, 10);

check('out of stock: only medicines the pharmacy keeps (a reorder level), none left',
  outOfStock([{ id: 'a', stock: 0, reorder: 10 }, { id: 'b', stock: 0, reorder: 0 }, { id: 'c', stock: 5, reorder: 10 }, { id: 'd', stock: -1, reorder: 2, deleted: true }]).map((p) => p.id).join() === 'a');
check('fridge not logged: a branch that logs readings, none today', tempsMissing([{ at: '2026-12-15T07:00', branchId: 'main' }], 'main', '2026-12-16', dayOf) === true);
check('…logged today: nothing to say', tempsMissing([{ at: '2026-12-16T07:00' }], 'main', '2026-12-16', dayOf) === false);
check('…a branch that never logs: not nagged', tempsMissing([{ at: '2026-12-15T07:00', branchId: 'b2' }], 'main', '2026-12-16', dayOf) === false);
const sales = [{ date: '2026-12-15T10:00', branchId: 'main', status: 'completed' }];
check('yesterday not closed: a branch that closes days, sales yesterday, no close', yesterdayOpen([{ day: '2026-12-10', open: false }], sales, 'main', '2026-12-15', dayOf) === true);
check('…closed: nothing to say', yesterdayOpen([{ day: '2026-12-15', open: false }], sales, 'main', '2026-12-15', dayOf) === false);
check('…reopened and not closed again: still open', yesterdayOpen([{ day: '2026-12-15', open: true }], sales, 'main', '2026-12-15', dayOf) === true);
check('…no sales yesterday: nothing to close', yesterdayOpen([{ day: '2026-12-10', open: false }], [], 'main', '2026-12-15', dayOf) === false);
check('…a pharmacy that never closes days: not nagged', yesterdayOpen([], sales, 'main', '2026-12-15', dayOf) === false);

const ms = expiryByMonth([{ expiry: '2026-12-20', qty: 10, cost: 500 }, { expiry: '2027-03', qty: 2, p: { cost: 1000 } }, { expiry: '2027-03-31', qty: 1, cost: 100 }, { expiry: '2026-11-01', qty: 5, cost: 9 }, { expiry: '2028-01-01', qty: 5, cost: 9 }, { expiry: '2027-01-01', qty: 0, cost: 9 }], new Date(2026, 11, 16));
check('expiry by month: 12 months from this one', ms.length === 12 && ms[0].ym === '2026-12' && ms[11].ym === '2027-11', ms.map((x) => x.ym).join());
check('…value at cost per month (batch cost, else the medicine\'s), batches counted', ms[0].value === 5000 && ms[0].batches === 1 && ms[3].value === 2100 && ms[3].batches === 2, JSON.stringify(ms[3]));
check('…already expired, later than a year or empty batches: left out', ms.reduce((a, x) => a + x.batches, 0) === 3);

check('price alert: 5% or more above the last cost is a rise, with its %', costUp(1100, 1000) === 10 && costUp(1050, 1000) === 5 && costUp(1040, 1000) === 0);
check('…a slip of 2 times or more is not a "rise" (the pack-price check says it), nor a drop', costUp(2000, 1000) === 0 && costUp(900, 1000) === 0 && costUp(1100, 0) === 0);
const rv = deliveryReview({ lines: [{ productId: 'p1', name: 'Amoxil', qty: 10, cost: 1200, price: 0, expiry: '2028-01-01' }], products: new Map([['p1', { cost: 1000, price: 2000 }]]), purchases: [], supplierId: 's', supplierName: 'S', invoice: '', date: '2026-12-16', today: '2026-12-16', total: 12000, invoiceTotal: 0 }, { money: (v) => String(v), date: (d) => d });
check('…the review before receiving says the rise and what it does to the margin', rv.warnings.some((w) => /cost went up 20%, 1000 → 1200/.test(w) && /margin is 40% \(was 50%\)/.test(w)), JSON.stringify(rv.warnings));

const mk = (cashier, n, extra = {}) => Array.from({ length: n }, () => ({ cashier, total: 1000, discount: 0, status: 'completed', ...extra }));
const st = staffPerformance([...mk('Amina', 10), ...mk('Brian', 4, { discount: 300, total: 700 }), ...mk('Brian', 2), ...mk('Brian', 2, { status: 'refunded' }), ...mk('Carol', 6, { edits: [{}] }), { cashier: 'Amina', total: -500, returnOf: 'x' }]);
const B = st.find((r) => r.name === 'Brian'), A = st.find((r) => r.name === 'Amina'), C = st.find((r) => r.name === 'Carol');
check('staff: sales, sold, discounts, refunds and changed sales per person (part returns left out)', A.n === 10 && A.total === 10000 && B.n === 8 && B.total === 4800 && B.discount === 1200 && B.refunds === 2 && B.refundValue === 2000 && C.edited === 6, JSON.stringify(st));
check('…discounts well above the pharmacy\'s rate, many refunds and many changed sales are flagged', B.flags.some((f) => /discounts 20%/.test(f)) && B.flags.some((f) => /2 refunds in 8 sales/.test(f)) && C.flags.some((f) => /6 sales changed/.test(f)) && !A.flags.length, JSON.stringify(st.map((r) => [r.name, r.flags])));
check('…too few sales, or one person only: nothing flagged', staffPerformance(mk('Solo', 20, { discount: 900, total: 100 }))[0].flags.length === 0 && staffPerformance([...mk('A', 10), ...mk('B', 3, { discount: 900, total: 100 })]).find((r) => r.name === 'B').flags.length === 0);

const wt = weeklyText({ start: '2026-12-07', end: '2026-12-13', total: 1200000, prevTotal: 1000000, count: 80, profit: 300000, prevProfit: 0, top: [{ name: 'Amoxil' }, { name: 'Panadol' }, { name: 'ORS' }, { name: 'Zinc' }] }, { fmt: (v) => 'UGX ' + v.toLocaleString('en-US'), pharmacy: 'Kampala Road', stock: 5000000, expiring: 3 });
check('weekly summary for WhatsApp: sales and change, profit, top 3, stock value, expiring', wt === ['Kampala Road · week 07/12/2026 to 13/12/2026', 'Sales: UGX 1,200,000 (+20% on the week before), 80 transactions', 'Profit: UGX 300,000', 'Top medicines: Amoxil, Panadol, ORS', 'Stock value at cost: UGX 5,000,000', 'Expiring within the warning period: 3 batches'].join('\n'), wt);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
