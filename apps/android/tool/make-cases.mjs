// Today's pharmacy rules (src/*.ts) run in Node on fictional, repeatable cases; the inputs and answers go to
// apps/android/cases/<area>.json and test/cases/ checks that the Dart rules give the same answer in every case.
//   node apps/android/tool/make-cases.mjs      again whenever src/ changes; Dart must then pass
/* global console */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as money from '../../../src/money.ts';
import * as tax from '../../../src/tax.ts';
import * as tenders from '../../../src/tenders.ts';
import * as loyalty from '../../../src/loyalty.ts';
import * as returns from '../../../src/returns.ts';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'cases');
let seed = 1;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (list) => list[int(0, list.length - 1)];
const chance = (p) => rnd() < p;
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const areas = {};
/** One area's cases: add(name, function, ...arguments) runs the rule on a copy and keeps its answer */
const area = (name, fill) => {
  seed = 20261230;
  const cases = [];
  fill((f, fn, ...a) => {
    const args = JSON.parse(JSON.stringify(a, (_, v) => (v === undefined ? null : v)));
    const answer = fn(...JSON.parse(JSON.stringify(args)));
    cases.push({ f, a: args, r: answer === undefined ? null : JSON.parse(JSON.stringify(answer)) });
    return answer;
  });
  areas[name] = cases;
};
const fmt = (n) => `UGX ${n}`;

area('money', (add) => {
  const odd = [0, 0.5, 1.5, 2.5, -0.5, -1.5, -2.5, -0.2, 1.005, -1.005, 2.675, 0.1 + 0.2, 1999.9999, 666.6666666666666, 0.49999999999999994, 1e9 + 0.5, null, '', '12.5', 'junk', ' 7 '];
  for (const n of odd) for (const d of [0, 1, 2]) add('round', money.round, n, d);
  times(120, () => add('round', money.round, (rnd() - 0.5) * 10 ** int(1, 9), int(0, 2)));
  times(80, () => add('lineTotal', money.lineTotal, { price: int(0, 500000) / pick([1, 3, 7, 10]), qty: int(1, 200) / pick([1, 1, 4]), ...(chance(0.4) ? { discount: int(0, 20000) } : {}) }, int(0, 2)));
  times(40, () => add('cartSubtotal', money.cartSubtotal, times(int(0, 6), () => ({ price: int(100, 90000) / pick([1, 3]), qty: int(1, 30), discount: pick([0, 0, 500]) })), pick([0, 0, 2])));
  times(80, () => add('taxOf', (net, rate, inclusive, decimals) => money.taxOf(net, rate, { inclusive, decimals }), int(-500000, 900000) / pick([1, 4]), pick([0, 5, 18, 16.5]), chance(0.5), int(0, 2)));
  times(40, () => add('unitPrice', money.unitPrice, int(100, 900000), pick([0, 1, 3, 7, 10, 28, 100]), int(0, 2)));
  for (const n of [0, 1, -1, 2.5, 7.833333333333333, 1200, 5.0000000001, 0.004, -0.126, 'x', null]) for (const u of ['', 'tablets', 'Boxes', 'Glasses', 'Bottles', 'ml']) add('formatQty', money.formatQty, n, u);
  const amounts = [0, 5, 999, 1000, 99999, 100000, 149999, 150000, 1234567, 12345678, 999949999, 1e9, 2.55e9, -350000, -1234.5, 0.5, 1.5, 2.5, 1.005, null];
  for (const n of amounts) for (const o of [{ currency: 'UGX', decimals: 0 }, { currency: 'KES', decimals: 2, locale: 'en-KE' }, { decimals: 1, locale: 'en-US' }]) { add('formatMoney', money.formatMoney, n, o); add('shortMoney', money.shortMoney, n, o); }
  times(150, () => { const n = (rnd() - 0.3) * 10 ** int(1, 8), d = int(0, 2); add('formatMoney', money.formatMoney, pick([n, Math.round(n * 1000) / 1000, Math.round(n) + 0.5]), { currency: 'UGX', decimals: d }); add('shortMoney', money.shortMoney, n * 1000, { currency: 'UGX', decimals: d }); });
});

const CATS = ['standard', 'zero', 'exempt', undefined, 'junk'];
const line = () => {
  const pack = chance(0.3) ? { name: pick(['Strip', 'Box']), size: pick([10, 12, 30]) } : null;
  const qty = pack ? pack.size * int(1, 4) : int(1, 40), price = pack ? int(300, 60000) / pack.size : pick([int(50, 40000), int(1000, 90000) / 3]);
  const kit = !pack && chance(0.15);
  const split = (q, id) => { const a = int(0, q); return [{ batchId: `${id}-a`, batch: 'A1', expiry: '2027-03-31', qty: a }, { batchId: `${id}-b`, batch: 'B2', qty: q - a }].filter((x) => x.qty); };
  const id = `m${int(1, 40)}`;
  return { id, name: `Medicine ${id}`, price, qty, taxCategory: pick(CATS), ...(chance(0.25) ? { discount: int(0, 400) } : {}), ...(pack ? { pack: { ...pack, count: qty / pack.size } } : {}),
    ...(kit ? { kit: { components: times(2, (k) => { const per = int(1, 3), cid = `c${k}${id}`; return { id: cid, name: cid, qty: per * qty, ...(chance(0.5) ? { per } : {}), alloc: split(per * qty, cid) }; }) }, alloc: [] } : chance(0.9) ? { alloc: split(qty, id) } : {}) };
};
const METHODS = [{ method: 'Cash', type: 'cash' }, { method: 'MTN MoMo', type: 'momo', bankId: 'b-mtn' }, { method: 'Card', type: 'other', bankId: 'b-card' }, { method: 'Credit', type: 'credit' }];
/** A sale as the till saves it, from random lines */
const sale = (decimals = 0) => {
  const items = times(int(1, 5), line), subtotal = money.round(money.cartSubtotal(items, decimals), decimals);
  const discount = chance(0.4) ? money.round(Math.min(subtotal, int(1, 5000)), decimals) : 0;
  const voucher = chance(0.15) ? { rewards: { voucherValue: Math.min(1000, subtotal - discount), voucherCode: 'V-TEST22' } } : {};
  const off = discount + loyalty.rewardOf(voucher), rate = pick([18, 18, 0]), per = chance(0.8), t = tax.saleTax(items, { discount: off, standardRate: rate, decimals });
  const total = money.round(subtotal - off + t.tax, decimals), share = chance(0.2) ? money.round(total * 0.7, decimals) : 0, due = money.round(total - share, decimals);
  const s = { id: `s${int(1000, 9999)}`, number: `R-MAI-01-${int(1, 999999)}`, date: '2026-12-01T09:30:00.000Z', customerId: 'c1', customerName: 'Amina Test', items, subtotal, discount, ...voucher, tax: t.tax, total, taxRate: rate, bankId: 'b-cash', status: 'completed',
    ...(per ? { taxBreakdown: t.breakdown } : {}), ...(share ? { insurance: { insurer: 'Test Health', share } } : {}) };
  const how = rnd();
  if (how < 0.5 || due < 10) return { ...s, payment: pick(['Cash', 'MTN MoMo']), paid: due, tendered: due };
  if (how < 0.7) return { ...s, payment: 'Credit', paid: money.round(due * pick([0, 0.3]), decimals) };
  const first = money.round(due * 0.4, decimals), x = tenders.settleSplit([{ ...pick(METHODS.slice(0, 3)), amount: first }, { ...pick(METHODS.slice(1)), amount: money.round(due - first, decimals) }], due, decimals);
  return x.ok ? { ...s, payment: 'Split', payments: x.payments, paid: x.paid, tendered: x.tendered } : { ...s, payment: 'Cash', paid: due };
};

area('tax', (add) => {
  for (const c of [...CATS, null]) { add('categoryOf', tax.categoryOf, { taxCategory: c }, {}); add('categoryOf', tax.categoryOf, { taxCategory: c }, { defaultTaxCategory: 'exempt' }); add('rateOf', tax.rateOf, c, 18); }
  add('categoryOf', tax.categoryOf, null, { defaultTaxCategory: 'junk' });
  times(80, () => add('shareDiscount', tax.shareDiscount, times(int(0, 6), () => int(0, 50000)), int(-10, 60000), pick([0, 0, 2])));
  times(120, () => { const d = pick([0, 0, 2]); add('saleTax', tax.saleTax, times(int(0, 6), line), { discount: pick([0, int(1, 9000)]), standardRate: pick([18, 18, 16.5, 0]), decimals: d }); });
  const some = times(30, () => sale(pick([0, 0, 2])));
  for (const s of some) { add('breakdownOf', tax.breakdownOf, s); add('receiptVatRows', (x) => tax.receiptVatRows(x, fmt), s); add('lineMarks', (x) => x.items.map((i) => tax.lineMark(x, i)), s); }
  add('receiptVatRows', (x) => tax.receiptVatRows(x, fmt), { tax: 500, total: 3000 });
  times(10, (k) => add('sumBreakdowns', tax.sumBreakdowns, some.slice(k, k + 6).map((s, i) => [s, i % 3 ? 1 : -1])));
});

area('tenders', (add) => {
  const some = times(60, () => sale(pick([0, 0, 2])));
  for (const s of [...some, null, {}, { total: 500 }, { total: 500, paid: 0 }, { total: 500, payment: 'credit', paid: 200 }]) {
    for (const f of ['tendersOf', 'cashOf', 'totalByMethod', 'payLabel', 'isSplit', 'isReturn']) add(f, tenders[f], s);
    add('paidWith', tenders.paidWith, s, 'Cash');
  }
  times(8, (k) => add('byMethod', tenders.byMethod, some.slice(k * 5, k * 5 + 12)));
  times(200, () => {
    const due = int(1, 90000) / pick([1, 1, 4]), n = int(1, 4), parts = times(n, () => ({ ...pick(METHODS), amount: pick([int(0, 60000), String(int(1, 9000)), '', Math.round(due / n), Math.ceil(due / n), due / n]), ...(chance(0.1) ? { ref: 'TX 123' } : {}) }));
    if (chance(0.05)) parts[0].amount = -5;
    add('settleSplit', (p, d, dec) => tenders.settleSplit(p, d, dec, fmt), parts, due, pick([0, 0, 2]));
  });
});

area('loyalty', (add) => {
  const cfgs = [null, {}, { loyalty: { on: false } }, { loyalty: { spend: 500, worth: 25, minRedeem: 10 } }, { loyalty: { spend: -1, worth: 'x', minRedeem: 0.4 } }, { loyalty: { spend: '2000', worth: 7.5, minRedeem: 33.9 } }];
  for (const s of cfgs) {
    const cfg = add('loyaltyOf', loyalty.loyaltyOf, s);
    for (const amount of [0, 999, 1000, 35500, 249999.99, null]) for (const who of ['c1', 'walk-in', '', null]) add('pointsFor', loyalty.pointsFor, amount, cfg, who);
    times(12, () => { add('pointsValue', loyalty.pointsValue, int(-5, 900) + pick([0, 0.7]), cfg, pick([0, 2])); add('maxRedeem', loyalty.maxRedeem, int(-20, 2000), int(0, 40000), cfg); });
    times(20, () => add('applyRewards', loyalty.applyRewards, { amount: int(-10, 60000), points: int(0, 3000), voucher: chance(0.5) ? { value: int(0, 20000) } : null, cfg, decimals: pick([0, 0, 2]) }));
  }
  const V = [{ code: 'V-7KQ2MX', value: 5000 }, { code: 'V-USED22', value: 5000, usedAt: '2026-01-01', usedNumber: 'R-1' }, { code: 'V-GONE22', value: 5000, cancelled: true }, { code: 'V-LATE22', value: 5000, expiry: '2026-12-01' }, { code: 'V-TODAY2', value: 5000, expiry: '2026-12-30T00:00' }, { code: 'V-NONE22', value: 0 }, { code: 'V-DEL222', value: 5, deleted: true }];
  for (const c of ['7kq2mx', ' v-7kq 2mx ', 'V7KQ2MX', 'V-USED22', 'gone22', 'V-LATE22', 'V-TODAY2', 'V-NONE22', 'V-DEL222', 'nothing', '', null]) { add('normCode', loyalty.normCode, c); add('checkVoucher', loyalty.checkVoucher, V, c, '2026-12-30'); }
  for (const v of V) { add('voucherState', loyalty.voucherState, v, '2026-12-30'); add('isUseOnly', loyalty.isUseOnly, V[0], { ...v, code: 'V-7KQ2MX', usedAt: 'x', usedSaleId: 's1' }); }
  const S = [{ customerId: 'c1', date: '2026-12-01', pointsEarned: 12, pointsBalance: 1340 }, { customerId: 'c1', date: '2026-12-01', pointsEarned: 3, rewards: { points: 1200, pointsValue: 12000 }, pointsBalance: 0 }, { customerId: 'walk-in', pointsEarned: 4 }, { customerId: 'c1', status: 'refunded', refundedAt: '2026-12-05', pointsEarned: 9, rewards: { points: 4, pointsValue: 40, voucherValue: 500, voucherCode: 'V-7KQ2MX' } }, { customerId: 'c1', returnOf: 'x', pointsEarned: 4 }, { customerId: 'c1', pointsEarned: 5, rewards: { points: 5 } }, null, {}];
  for (const s of S) for (const f of ['pointsEntries', 'rewardLines', 'pointsLine', 'rewardOf']) add(f, loyalty[f], s);
});

area('returns', (add) => {
  times(45, () => {
    const dec = pick([0, 0, 0, 2]), s = sale(dec), earlier = [];
    for (let step = 0; step < 4; step++) {
      const open = add('returnable', returns.returnable, s, earlier);
      add('fullyReturned', returns.fullyReturned, s, earlier);
      if (!open.length) { add('planReturn', returns.planReturn, s, earlier, [{ line: 0, qty: 1 }], dec); break; }
      const all = step === 3 || chance(0.25);
      const picks = (all ? open : open.filter(() => chance(0.6))).map((x) => ({ line: x.line, qty: all ? x.left : x.step * int(1, Math.max(1, Math.floor(x.left / x.step))) }));
      if (chance(0.08)) picks.push(pick([{ line: open[0].line, qty: 1e6 }, { line: 99, qty: 1 }, { line: open[0].line, qty: 0.5 }, { line: open[0].line, qty: -1 }]));
      const plan = add('planReturn', returns.planReturn, s, earlier, picks, dec);
      if (!plan.ok) continue;
      const rec = add('returnRecord', returns.returnRecord, s, plan, chance(0.5) ? { reason: 'Wrong strength', approvedBy: 'u2' } : {});
      earlier.push(JSON.parse(JSON.stringify({ ...rec, id: `r${step}`, number: `CN-${step}` })));
    }
  });
  const s = sale();
  add('planReturn', returns.planReturn, { ...s, status: 'refunded' }, [], [{ line: 0, qty: s.items[0].qty }], 0);
  add('planReturn', returns.planReturn, s, [], [], 0);
  add('returnsOf', returns.returnsOf, { id: 'a' }, [{ returnOf: 'a' }, { returnOf: 'b' }, { returnOf: 'a', deleted: true }, null]);
});

fs.mkdirSync(out, { recursive: true });
let total = 0;
for (const [name, cases] of Object.entries(areas)) {
  fs.writeFileSync(path.join(out, `${name}.json`), `[\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);
  total += cases.length;
  console.log(`${name}: ${cases.length}`);
}
console.log(`${total} cases`);
