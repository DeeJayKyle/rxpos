// Today's pharmacy rules (src/*.ts) run in Node on fictional, repeatable cases; the inputs and answers go to
// apps/android/cases/<area>.json and test/cases/ checks that the Dart rules give the same answer in every case.
//   node apps/android/tool/make-cases.mjs      again whenever src/ changes; Dart must then pass
/* global console, process */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import * as money from '../../../src/money.ts';
import * as tax from '../../../src/tax.ts';
import * as tenders from '../../../src/tenders.ts';
import * as loyalty from '../../../src/loyalty.ts';
import * as returns from '../../../src/returns.ts';
import * as fefo from '../../../src/fefo.ts';
import * as packs from '../../../src/packs.ts';
import * as kits from '../../../src/kits.ts';
import * as insurance from '../../../src/insurance.ts';
import { searchProducts } from '../../../src/search.ts';
import { ownerFacts } from '../../../src/components/aiFacts.ts';
import { overLimit } from '../../../src/credit.ts';
import { safetyCheck } from '../../../src/clinical.ts';
import * as refills from '../../../src/rxrules.ts';
import * as balances from '../../../src/balances.ts';
import * as cash from '../../../src/cashmoves.ts';
import * as cashup from '../../../src/cashup.ts';
import * as shiftReport from '../../../src/shiftreport.ts';
import * as shiftNotes from '../../../src/shiftnotes.ts';
import * as days from '../../../src/dayclose.ts';
import * as numbers from '../../../src/docnumbers.ts';
import * as escpos from '../../../src/escpos.ts';
import * as access from '../../../src/access.ts';
import * as home from '../../../src/homedelivery.ts';
import * as desk from '../../../src/cashierdesk.ts';
import { pageColour, figureLevel } from '../../../src/pagecolour.ts';
import { deskReport, minutesText } from '../../../src/deskreport.ts';
import { slipCode, asSlipCode } from '../../../src/drafts.ts';
import * as dstock from '../../../src/deliverystock.ts';
import * as history from '../../../src/historywindow.ts';
import * as landing from '../../../src/landing.ts';
import * as side from '../../../src/sidemenu.ts';
import * as control from '../../../src/stockcontrol.ts';
import * as over from '../../../src/oversold.ts';
import * as mini from '../../../src/minicount.ts';
import * as board from '../../../src/proinsight.ts';
import { toCSV } from '../../../src/pharmacyrules.ts';
import * as custmerge from '../../../src/custmerge.ts';
import * as morning from '../../../src/morning.ts';
import * as dash from '../../../src/dashboard.ts';
import * as branchRules from '../../../src/branchrules.ts';
import * as statements from '../../../src/statements.ts';
import { staffPerformance } from '../../../src/staffperf.ts';
import { dailyTotals } from '../../../src/dailytotals.ts';
import { reportSummary } from '../../../src/reportSummary.ts';
import { weeklyText } from '../../../src/weeklytext.ts';
import * as auditText from '../../../src/auditText.ts';
import { stockValue } from '../../../src/stockvalue.ts';
import { largeCash } from '../../../src/entrychecks.ts';
import * as missed from '../../../src/missed.ts';
import * as pricelog from '../../../src/pricelog.ts';
import * as clearance from '../../../src/clearance.ts';
import * as finance from '../../../src/finance.ts';
import * as ledger from '../../../src/stockledger.ts';
import * as buying from '../../../src/purchaselines.ts';
import * as review from '../../../src/deliverychecks.ts';
import * as scanCheck from '../../../src/deliverycheck.ts';
import * as naming from '../../../src/invoiceMatch.ts';
import * as drafts from '../../../src/drafts.ts';
import { normDate, oldDeliveryDays } from '../../../src/invoicedates.ts';
import { confidenceOf } from '../../../src/ai/client.ts';
import * as counting from '../../../src/stockcount.ts';
import * as branchExpiry from '../../../src/branchexpiry.ts';
import * as recall from '../../../src/recall.ts';
import * as swap from '../../../src/reassign.ts';
import * as asking from '../../../src/branchrequests.ts';
import { compareBranches } from '../../../src/branchcompare.ts';
import { supplierScores } from '../../../src/supplierscore.ts';
import { staffChecks, removedBy } from '../../../src/staffchecks.ts';
import { samePhone, dateWarning, amountWarning, overpaid } from '../../../src/entrychecks.ts';
import * as deadstock from '../../../src/deadstock.ts';
import * as orders from '../../../src/poPlan.ts';
import { dayOf, localDate } from '../../../src/dates.ts';
import { HUBS, VIEW_OF } from '../../../src/hubs.ts';
import { stripTypeScriptTypes } from 'node:module';
import { TABLES } from './tables.mjs';
import * as notes from '../../../src/notes.ts';
import * as help from '../../../src/helpfaq.ts';
import * as weather from '../../../src/weather.ts';
import { HEALTH_TIPS, tipFor } from '../../../src/data/health-tips.ts';
import { isFeaturable } from '../../../src/promote.ts';
import * as aiClient from '../../../src/ai/client.ts';
import { infoKey } from '../../../src/ai/druginfo.ts';
import { planLine, planState } from '../../../src/plan.ts';
import * as themes from '../../../src/themes.ts';
import * as prolook from '../../../src/prolook.ts';
import { fiscalText, unfiscalised, creditsToDo } from '../../../src/efris.ts';

// "today" in every case is 30 December 2026, whatever day this runs on, and on any computer's clock setting
process.env.TZ = 'UTC';
const NOW = Date.parse('2026-12-30T09:00:00Z'), RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } };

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

const day = (from, to) => new RealDate(NOW + int(from, to) * 864e5).toISOString().slice(0, 10);
const attempt = (fn) => { try { return fn(); } catch (e) { return { error: e.message }; } };

area('stock', (add) => {
  const batch = (k) => ({ id: chance(0.1) ? `lb-m1${k}` : `b${k}`, productId: 'm1', qty: pick([0, int(1, 40), int(1, 40), -int(1, 5), 2.5]), batch: `B${k}`, expiry: chance(0.15) ? '' : day(-60, 500), cost: pick([0, int(50, 900)]) });
  times(200, () => {
    const list = times(int(0, 5), batch).sort((a, b) => (a.expiry || '9').localeCompare(b.expiry || '9')), q = pick([int(1, 60), 0.5, 2.5]);
    const allowExpired = chance(0.2), got = add('allocate', (b, n, x) => fefo.allocate(b, n, { allowExpired: x }), list, q, allowExpired);
    add('removalSplit', (b, id, n) => attempt(() => fefo.removalSplit(b, id, n)), list, list[1]?.id ?? 'none', q);
    add('allocCost', (a, costs, fb) => fefo.allocCost(a, (id) => costs[id], fb), got, Object.fromEntries(list.map((b) => [b.id, b.cost])), pick([0, 120, 333.3333]));
    add('mixedCost', fefo.mixedCost, pick([-3, 0, int(1, 90)]), pick([0, int(1, 900)]), pick([0, int(1, 90)]), pick([0, int(1, 900), 333.3333]));
  });
  for (const n of [-1, 0, 1, 90, 91, 92, 183, 184, 400]) add('expiryLevel', fefo.expiryLevel, new RealDate(NOW + n * 864e5).toISOString().slice(0, 10), '2026-12-30');
  const pack = (name, size) => ({ name, size, ...(chance(0.6) ? { price: int(500, 90000) } : {}), ...(chance(0.4) ? { wholesale: int(400, 80000) } : {}) });
  const med = () => ({ id: 'm1', name: 'Test med', unit: pick(['Tablet', 'Box', '']), price: int(0, 4000), wholesale: pick([0, int(1, 3000)]), cost: pick([0, int(1, 2500) / 3]), reorder: pick([0, 20]), stock: int(0, 150),
    packs: [pack('Strip', 10), pack('Box', 100), pack('Pair', 2), pack('', 5), pack('One', 1)].filter(() => chance(0.6)), ...(chance(0.5) ? { sellAs: pick(['', 'Strip', 'Box', 'Gone']) } : {}), ...(chance(0.3) ? { loose: false } : {}),
    ...(chance(0.3) ? { unitChanges: [{ at: '2026-06-01T00:00:00Z', factor: 10 }, { at: '2026-09-01T00:00:00Z', factor: 3 }] } : {}) });
  times(150, () => {
    const p = med(), s = pick([{}, { sellUnitRetail: 'pack' }, { sellUnitWholesale: 'unit' }]), whole = chance(0.5);
    add('startPack', packs.startPack, p, s, whole);
    for (const k of packs.packsOf(p)) add('packPrice', packs.packPrice, k, p.price, whole);
    add('unitScaleAt', packs.unitScaleAt, p, pick(['2026-05-01', '2026-07-01T10:00:00Z', '2026-12-01', null]));
    const lots = times(int(0, 3), (k) => ({ branchId: 'main', batchId: k ? `b${k}` : null, qty: int(0, 30) })), stored = times(3, (k) => ({ id: `b${k}`, productId: k === 2 ? 'other' : 'm1', cost: pick([0, int(1, 9000)]) }));
    add('unitChange', (x, o) => attempt(() => packs.unitChange(x, o)), p, { to: pick(['Capsule', 'Tablet', ' ', 'Capsule']), factor: pick([10, 30, 1, 2.5, 100]), lots, batches: stored, at: '2026-12-30T09:00:00Z', by: 'Tia Admin', decimals: pick([0, 0, 2]) });
  });
  times(80, () => {
    const meds = times(6, (k) => ({ id: `k${k}`, name: `Part ${k}`, cost: int(0, 900), price: int(0, 2000), ...(chance(0.6) ? { wholesale: int(0, 1500) } : {}), rx: chance(0.2), controlled: chance(0.1), expiry: chance(0.8) ? day(1, 400) : '', stock: int(0, 40) }));
    const rec = { id: 'kit1', name: 'Test kit', kit: { items: [...times(int(0, 3), () => ({ productId: `k${int(0, 6)}`, qty: pick([1, 2, 0.5, 0]) })), ...(chance(0.4) ? [{ service: true, name: ' Testing fee ', price: 3000, cost: 500 }] : [])], ...(chance(0.3) ? { price: 9000 } : {}), ...(chance(0.2) ? { wholesale: 7000 } : {}) }, ...(chance(0.1) ? { active: false } : {}) };
    const swaps = chance(0.3) ? { k0: 'k5' } : {};
    const view = add('kitView', (r, list, w) => { const v = kits.kitView(r, new Map(list.map((p) => [p.id, p])), { swaps: w }); return { ...Object.fromEntries(['canMake', 'cost', 'listPrice', 'price', 'wholesale', 'margin', 'expiry', 'rx', 'controlled', 'services'].map((k) => [k, v[k]])), components: v.components, short: v.short.map((c) => c.productId), text: kits.shortText(v) }; }, rec, meds, swaps);
    add('kitActive', kits.kitActive, rec);
    if (!view.components.length) return;
    const n = pick([1, 2, 3, -1]), item = { id: 'kit1', name: 'Test kit', qty: n, price: view.price, kit: { components: view.components.map((c) => ({ id: c.productId, name: c.name, ...(chance(0.7) ? { per: c.qty } : {}), qty: c.qty * n, ...(c.swappedFrom ? { swappedFrom: c.swappedFrom, swappedFromName: 'Part 0' } : {}), alloc: chance(0.7) ? [{ batchId: 'x', qty: c.qty * n }] : [] })), services: view.services } };
    for (const f of ['stockParts', 'unitsUsed', 'kitContents']) add(f, kits[f], item);
  });
  const found = [{ id: '1', name: 'Alcohol Swabs 100s', stock: 0 }, { id: '2', name: 'Swab, sterile', stock: 5 }, { id: '3', name: 'Blood Lancets', stock: 3 }, { id: '4', name: 'Lancet', stock: 0 }, { id: '5', name: 'Crêpe bandage', stock: 2 }, { id: '6', name: 'Povidone-Iodine 10%', generic: 'povidone', stock: 1 }, { id: '7', name: 'Glove', stock: 1, kit: { items: [] } }];
  for (const t of kits.KIT_TEMPLATES) add('matchTemplate', (key, list) => kits.matchTemplate(kits.KIT_TEMPLATES.find((x) => x.key === key), list), t.key, found);
  for (const b of [null, {}, { code: 'ntd-1' }, { code: 'TOOLONGCODE' }, { name: 'Ntinda' }, { name: 'École 2' }, { name: '--' }]) add('branchCode', numbers.branchCode, b);
  for (const [t, n] of [[1, 1], [12, 412], [100, 1234567]]) add('formatNumber', numbers.formatNumber, 'R', 'NTD', t, n);
});

/** A made-up fortnight at two branches: everything that moves cash, debts, points and stock */
const pharmacy = () => {
  const at = () => new RealDate(NOW - int(0, 14 * 24 * 60) * 6e4).toISOString(), who = () => pick(['Amina', 'Ben']), branch = () => pick([{}, { branchId: 'main' }, { branchId: 'kla' }]);
  const account = () => pick([{}, { bankId: 'cash-drawer' }, { bankId: 'b-mtn' }]), some = (n, f) => times(int(0, n), f);
  const sales = [];
  for (let k = 0; k < 14; k++) {
    const s = { ...sale(0), id: `s${k}`, date: at(), cashier: who(), ...branch(), ...(chance(0.4) ? { pointsEarned: int(1, 20) } : {}) };
    if (s.insurance && chance(0.8)) s.insurance.insurerId = 'i1';
    if (chance(0.1)) s.imported = true;
    if (chance(0.15)) Object.assign(s, { status: 'refunded', refundedAt: at(), refundedBy: who() });
    if (chance(0.2)) s.momo = { provider: pick(['MTN', 'airtel']) };
    sales.push(s);
    const open = returns.returnable(s, []);
    if (s.status !== 'refunded' && open.length && chance(0.3)) {
      const plan = returns.planReturn(s, [], [{ line: open[0].line, qty: open[0].step }], 0);
      if (plan.ok) sales.push(JSON.parse(JSON.stringify({ ...returns.returnRecord(s, plan), id: `r${k}`, date: at(), cashier: who(), branchId: s.branchId })));
    }
  }
  return {
    sales, movements: some(20, () => ({ productId: `m${int(1, 4)}`, batchId: pick([null, 'b1', 'b2']), qty: int(-9, 30), date: at(), ...branch(), ...(chance(0.05) ? { deleted: true } : {}) })),
    purchases: some(4, () => ({ supplierId: pick(['p1', 'p2', '']), total: int(1, 9) * 10000, ...(chance(0.6) ? { paid: int(0, 9) * 10000 } : {}), date: day(-14, 0), ...account() })),
    supplierReturns: some(3, () => ({ supplierId: 'p1', settle: pick(['credit', 'cash']), total: int(0, 5) * 1000, date: day(-14, 0), ...account() })),
    expenses: some(6, () => ({ amount: int(1, 90) * 500, date: day(-14, 0), recordedBy: who(), ...account(), ...branch() })),
    payments: some(8, () => ({ kind: pick(['customer', 'supplier', 'insurer', 'loan']), partyId: pick(['c1', 'p1', 'i1', 'l1']), amount: int(0, 90) * 500, date: day(-14, 0), by: who(), ...account(), ...branch() })),
    loans: some(2, () => ({ id: 'l1', amount: 500000, date: day(-14, 0), ...account() })),
    bankTx: some(4, () => ({ type: pick(['Deposit', 'Withdrawal', 'Transfer']), bankId: 'b-mtn', ...(chance(0.5) ? { fromId: 'b-mtn', toId: 'b-card' } : {}), amount: int(1, 90) * 1000, date: day(-14, 0) })),
    cashMoves: some(6, () => ({ kind: pick(['in', 'out']), amount: int(1, 90) * 500, reason: pick(['Petty expense', cash.SAFE]), date: at(), user: who(), ...(chance(0.4) ? { shiftId: pick(['sh1', 'sh2']) } : {}), ...branch() })),
  };
};
const plainDay = (v) => String(v || '').slice(0, 10);

area('cash', (add) => {
  times(60, () => add('copayOf', insurance.copayOf, { copayPct: pick([0, 10, 33.3, 150, -5]), copayFixed: pick([0, 5000]), ...(chance(0.4) ? { limit: 20000 } : {}) }, pick([0, int(1, 90000), int(1, 90000) / 4, -500]), pick([0, 0, 2])));
  times(24, () => {
    const db = pharmacy(), W = `${day(-14, 0)}T00:00:00.000Z`;
    for (const s of db.sales.slice(0, 8)) { add('insurerShare', insurance.insurerShare, s); add('clientOwes', insurance.clientOwes, s); }
    const lists = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Object.fromEntries([...v].sort(([a], [b]) => (a < b ? -1 : 1)))]));
    add('sumEntries', (d) => lists(balances.sumEntries(d)), db);
    add('broughtForward', (d, w) => lists(balances.broughtForward(d, w)), db, W);
    // the cash book: every record numbered and named, some opening money, split payments and returns included
    const named = Object.fromEntries(Object.entries(db).map(([t, l]) => [t, l.map((r, i) => ({ id: `${t}${i}`, ...(chance(0.5) ? { note: pick(['', 'Sample']) } : {}), ...r }))]));
    const book = { ...named, sales: named.sales.map((s) => ({ number: 'CN1', ...s })), banks: [{ id: 'cash-drawer', name: 'Cash at hand', opening: int(0, 9) * 1000 }, { id: 'b-mtn', name: 'MTN' }], bankTx: named.bankTx.map((x) => ({ fromId: 'b-mtn', toId: 'b-card', ...x })), customers: [{ id: 'c1', name: 'Client' }], suppliers: [{ id: 'p1', name: 'Supplier' }],
      insurers: [{ id: 'i1', name: 'Insurer' }], expenseCategories: [{ id: 'x1', name: 'Rent' }],
      loans: named.loans.map((l) => ({ ...l, lender: 'Lender' })), purchases: named.purchases.map((p) => ({ ...p, supplierName: 'Supplier', invoice: pick(['', 'INV1']) })),
      supplierReturns: named.supplierReturns.map((r) => ({ ...r, number: 'SR1', supplierName: 'Supplier' })), expenses: named.expenses.map((x) => ({ ...x, ...pick([{}, { categoryId: 'x1' }, { description: 'Airtime' }]) })) };
    add('ledger', finance.ledger, book);
    add('accountBalances', finance.accountBalances, book);
    for (const account of ['cash-drawer', 'b-mtn']) for (const [from, to] of [[day(-14, 0), day(0, 0)], [day(-9, 0), day(-3, 0)], [day(2, 0), day(5, 0)]]) add('cashBook', finance.cashBook, book, account, from, to);
    // a phone with recent months only, its older records fetched; a bank statement ticked in part; the accountant's sheet
    const recent = { ...book, sales: book.sales.slice(1), payments: book.payments.slice(1) };
    add('cashBookWhole', (d, account, from, to, whole) => finance.cashBook(d, account, from, to, whole), recent, 'cash-drawer', day(-14, 0), day(0, 0), book);
    for (const account of ['b-mtn', 'cash-drawer']) {
      const b = finance.cashBook(book, account, day(-9, 0), day(0, 0)), seen = b.rows.filter(() => chance(0.5)).map((e) => finance.matchId(account, e));
      add('reconcile', (d, x, from, to, ids, said) => finance.reconcile(finance.cashBook(d, x, from, to), new Set(ids), x, said), book, account, day(-9, 0), day(0, 0), seen, pick([null, 0, 12500, -300]));
    }
    add('journal', finance.journal, book, day(-9, 0), day(0, 0));
    for (const s of db.sales.slice(0, 5)) add('entriesOf', balances.entriesOf, 'sales', s);
    for (const branchId of [undefined, 'kla']) {
      const d = day(-14, 0), shift = { id: pick(['sh1', 'sh3']), user: 'Amina', branchId, openedAt: `${day(-13, -5)}T07:00:00.000Z`, float: pick([0, 50000]) }, end = `${day(-4, 0)}T20:00:00.000Z`;
      add('dayCash', (x, b, k) => cash.dayCash(x, b, k, plainDay), db, branchId, d);
      add('daySnapshot', (x, b, k) => days.daySnapshot(x, b, k, plainDay), db, branchId, d);
      add('shiftCash', (x, s, e) => cash.shiftCash(x, s, e, plainDay), db, shift, end);
      const want = add('momoExpected', (x, set, s, e) => cashup.momoExpected({ ...x, settings: set }, s, e), db, pick([{}, { paymentMethods: METHODS.map((m) => ({ name: m.method, type: m.type })) }]), shift, end);
      const done = add('momoCashup', cashup.momoCashup, want, { mtn: pick(['', '0', String(want.mtn), int(0, 90000)]), airtel: pick([null, ' ', 5000]) });
      add('momoAudit', (m) => cashup.momoAudit(m, fmt), done);
      for (const show of [true, false]) add('momoRows', (m, x) => cashup.momoRows(m, fmt, x), done, show);
    }
  });
  const closes = [{ day: '2026-12-01' }, { day: '2026-12-02', open: true }, { day: '2026-11', branchId: 'kla' }, { day: '2026-10' }, null, {}];
  for (const date of ['2026-12-01', '2026-12-01T23:59:00.000Z', '2026-12-02', '2026-11-15', '2026-10-31T10:00:00Z', '2026-09-30', '', null]) for (const branchId of [undefined, '', 'main', 'kla']) add('inClosedDay', (r, c) => days.inClosedDay(r, days.closedSet(c), plainDay), { date, branchId }, closes);
  for (const v of ['2026-11', '2026-11-01', '', null]) add('isMonth', days.isMonth, v);
  for (const m of [null, { kind: 'out', reason: cash.SAFE }, { kind: 'in', reason: cash.SAFE }]) add('isSafeMove', cash.isSafeMove, m);
  for (const s of [null, {}, { drawerLimit: '300000' }, { drawerLimit: -5 }]) add('drawerLimit', cash.drawerLimit, s);
});

area('shifts', (add) => {
  const now = '2026-12-30T09:00:00.000Z', at = Date.parse(now), ago = (h) => new Date(at - h * 36e5).toISOString();
  const count = () => Object.fromEntries([...shiftReport.NOTES.filter(() => chance(0.3)).map((n) => [n, pick([1, 3, 12, 0])]), ...(chance(0.5) ? [['coins', pick([0, 350, 1275.5])]] : [])]);
  for (const c of [null, {}, { 1000: '3', coins: '50' }, { 70: 4 }]) add('countedOf', shiftReport.countedOf, c);
  times(220, () => {
    const parts = { float: pick([0, 20000]), sales: int(0, 90) * 500, refunds: pick([0, 1500]), returns: pick([0, 700]), debts: pick([0, 4000]), paidIn: pick([0, 2000]), paidOut: pick([0, 500]), spent: pick([0, 3000.5]) };
    const counts = count(), counted = add('countedOf', shiftReport.countedOf, counts), expected = pick([counted, 20000, 61250.5]);
    add('cashRows', shiftReport.cashRows, parts);
    const momo = cashup.momoCashup({ mtn: pick([0, 12000]), airtel: pick([0, 5000]), unknown: pick([0, 800]) }, { mtn: pick(['', '12000', '9000']), airtel: pick(['', '0', '5500']) });
    const shift = { id: 'sh1', user: 'Amina', float: parts.float, openedAt: ago(9), counts, counted, expected, variance: counted - expected, note: pick(['', 'Gave wrong change']),
      ...(chance(0.9) ? { closedAt: ago(1) } : {}), ...(chance(0.12) ? { rebuilt: true } : {}), ...(chance(0.5) ? { momo } : {}),
      ...(chance(0.9) ? { summary: { count: int(0, 40), total: int(0, 90) * 1000, byMethod: pick([{}, { Cash: 5000, 'Mobile Money': 7000 }]), credit: pick([0, 3000]), discounts: pick([0, 250]), refunds: pick([0, 2]), refundTotal: pick([0, 2200]), ...(chance(0.4) ? { insured: 9000 } : {}), ...(chance(0.7) ? { cash: parts } : {}) } } : {}) };
    for (const can of [['shifts.edit'], []]) add('canEditShift', (c, s) => shiftReport.canEditShift((p) => c.includes(p), s), can, shift);
    const edit = { counts: count(), note: pick(['', ' Recounted ', 'x'.repeat(320)]), reason: pick([' Miscounted ', 'y'.repeat(210)]), momo: { mtn: pick(['', '7000']), airtel: pick(['', '5000']) } };
    const after = shift.closedAt ? add('editedShift', (s, e) => shiftReport.editedShift(s, e, 'Manager', now), shift, edit) : shift;
    for (const s of [shift, after]) for (const show of [true, false]) { add('shiftReportRows', (x, m) => shiftReport.shiftReportRows(x, fmt, m).map(([k, v, big]) => [k, v, !!big]), s, show); add('editLines', (x, m) => shiftReport.editLines(x, fmt, m), s, show); }
  });
  times(200, (k) => {
    const shifts = Array.from({ length: int(0, 6) }, (_, i) => {
      const from = pick([4, 20, 40, 70, 90]), closed = chance(0.85);
      return { id: `n${k}-${i}`, user: pick(['Amina', 'Dan']), ...pick([{}, { branchId: 'main' }, { branchId: 'kla' }]), openedAt: ago(from + i / 7), ...(closed ? { closedAt: ago(from - 3 - i / 9) } : {}), ...(chance(0.7) ? { handover: `Note ${i}`, ...(chance(0.8) ? { handoverAt: ago(from - 2 - i / 9) } : {}) } : {}) };
    });
    const keys = shifts.map(shiftNotes.noteKey);
    for (const s of shifts) if (chance(0.3)) s.readNotes = keys.filter(() => chance(0.4));
    const mine = pick([null, { id: 'me', openedAt: ago(pick([0.5, 10, 60])), ...pick([{}, { branchId: 'kla' }]), ...(chance(0.3) ? { readNotes: keys.slice(0, 2) } : {}), ...(chance(0.1) ? { closedAt: now } : {}) }, ...shifts.slice(0, 1)]);
    for (const s of shifts.slice(0, 1)) add('noteKey', shiftNotes.noteKey, s);
    add('notesFor', (l, m) => shiftNotes.notesFor(l, m, at), shifts, mine);
  });
});

area('efris', (add) => {
  const now = Date.parse('2026-12-30T09:00:00.000Z'), ago = (h) => new Date(now - h * 36e5).toISOString(), ids = (l) => l.map((x) => x.id);
  times(260, () => {
    const sales = Array.from({ length: int(0, 7) }, (_, i) => ({ id: `s${i}`, number: chance(0.9) ? `R-${i}` : '', date: ago(pick([1, 5, 30, 400, 900])), status: pick(['completed', 'completed', 'refunded']), ...pick([{}, {}, {}, { training: true }, { proforma: true }, { returnOf: `s${int(0, 3)}` }]) }));
    const note = () => pick([undefined, null, { status: 'pending', at: ago(1) }, { status: 'pending', at: ago(30), checked: ago(0.1) }, { status: 'failed', lastTry: ago(pick([1, 7])) }, { status: 'failed' }, { status: 'approved', fdn: '9' }]);
    const fiscal = sales.filter(() => chance(0.5)).map((s) => ({ id: s.id, ...pick([{ status: 'issued' }, { status: 'issued' }, { status: 'failed', lastTry: ago(pick([2, 6.5])) }, { status: 'failed' }, { kind: 'credit' }]), creditNote: note() }));
    const settings = pick([{ efrisOn: true }, { efrisOn: true, efrisFrom: ago(pick([20, 500])) }, { efrisOn: true, efrisFrom: 'x' }, {}]), db = JSON.parse(JSON.stringify({ settings, sales, fiscal }));
    add('unfiscalised', (d) => ids(unfiscalised(d, { now })), db);
    add('creditsToDo', (d) => { const r = creditsToDo(d, { now }); return { apply: ids(r.apply), check: ids(r.check) }; }, db);
  });
});

area('receipt', (add) => {
  const odd = ['2 × Panadol · café — ok', 'UGX\u00a01,000', '漢字 tablets', 'a\nb  c', '', 'Supercalifragilisticexpialidocious syrup 100ml', '😀 Crème “new” … ✓ • Ñandú', 'ÅÇ Őű', Array.from({ length: 0x24f - 0xbf }, (_, k) => String.fromCharCode(0xc0 + k)).join(''), Array.from({ length: 256 }, (_, k) => String.fromCharCode(0x1e00 + k)).join('')];
  for (const s of odd) { add('ascii', escpos.ascii, s); for (const w of [1, 12, 32]) add('wrap', escpos.wrap, s, w); for (const r of ['UGX 12,000', 'a very long right hand side indeed']) add('twoCols', escpos.twoCols, s, r, 32); }
  for (const p of [2, 5]) add('drawerKick', (n) => [...escpos.drawerKick(n)], p);
  for (const o of [{ paper: 58, detail: 'Front till, network 192.168.1.50' }, { paper: 80, kick: 5 }]) add('testPageBytes', (x) => escpos.toBase64(escpos.testPageBytes(x)), o);
  const issued = { status: 'issued', fdn: '3240012', code: 'ABC123', qr: 'https://example.com/' + 'x'.repeat(260), env: 'test', deviceNo: 'D1' };
  const fiscals = [null, { status: 'pending' }, issued, { ...issued, qr: '', env: 'live', creditNote: { fdn: '99' } }, { kind: 'credit', oriFdn: '3240012', creditNote: { status: 'failed', error: 'no reply' } }, { kind: 'credit', oriFdn: '1', creditNote: { status: 'pending' } }, { kind: 'credit', oriFdn: '1' }, { kind: 'credit', oriFdn: '1', creditNote: { fdn: '7' } }];
  for (const f of fiscals) add('fiscalText', fiscalText, f);
  const print = (s, o) => escpos.toBase64(escpos.receiptBytes(s, { ...o, fmt: (n) => 'UGX ' + (Number(n) || 0) }));
  times(220, (k) => {
    const s = { ...sale(pick([0, 2])), number: pick([`R-NTD-01-${String(k).padStart(6, '0')}`, `PF-NTD-01-${k}`, `R-${'9'.repeat(45)}`]), cashier: pick(['Amina', '', 'José']), createdBy: 'Ben', customerName: pick(['Walk-in Customer', 'Test Patient', null]) };
    s.items = s.items.map((i) => ({ ...i, name: pick(['Paracetamol 500mg', 'Amoxicillin 250mg capsules (a very long name that has to wrap)', 'Crème — 5%']),
      ...(chance(0.3) ? { pack: { count: int(1, 4), name: 'Box', size: 21, price: int(1, 9) * 1000 } } : {}), alloc: times(int(0, 2), () => ({ batch: pick(['B12', '']), expiry: pick(['2027-06-30', '']) })),
      ...(chance(0.3) ? { directions: { dose: '1 cap', freq: pick(['3 times a day', '']), days: pick([7, 0]), notes: pick([[], ['after food', 'no alcohol']]) } } : {}),
      ...(chance(0.1) ? { kit: { components: [{ id: 'a', name: 'Lancet', per: 2, qty: 2 }], services: [{ name: 'Testing fee' }] } } : {}) }));
    Object.assign(s, pick([{}, {}, { training: true }, { desk: { token: 14, by: 'Ben' } }, { status: 'refunded' }, { returnOf: 'x', returnOfNumber: 'R-1' }, { momo: { provider: 'airtel', txid: 'T1', confirmed: true } }, { momo: { txid: 'T2', manual: true } }]));
    if (s.insurance) Object.assign(s.insurance, { insurer: 'Test Insurer', scheme: 'Gold', memberNo: 'M-1' });
    add('receiptBytes', print, s, { settings: pick([{}, { name: 'Test Pharmacy', phone: '0700 000000', tin: '1000', receiptFooter: 'Thank you.\nGet well soon!' }, { name: 'Made-up Community Pharmacy Limited', efrisOn: true }]),
      branchName: pick(['', 'Main']), address: pick(['', 'Plot 1, Test Road, near the made-up market']), when: pick(['', '26/11/2026 13:00']), paper: pick([58, 80]), kick: pick([false, 2, 5]), cut: chance(0.8), fiscal: pick(fiscals) });
  });
});

area('history', (add) => {
  const old = '2026-01-05T08:00:00.000Z', W = '2026-06-01';
  times(300, (k) => {
    const t = pick([...history.WINDOWED, 'products', 'prescriptions']), db = pharmacy(), known = db[t]?.length ? pick(db[t]) : {};
    const r = { ...known, id: `x${k}`, ...(chance(0.85) ? { date: chance(0.7) ? old : '2026-07-01' } : { date: '', at: pick([old, '2026-08-01']) }), ...(chance(0.6) ? { status: pick(['Requested', 'In transit', 'Received', 'To send', 'On the way', 'Delivered', 'Came back', 'refunded', 'Closed']) } : {}),
      ...(t === 'homeDeliveries' ? { fee: pick([0, 3000]), collect: pick([0, 9000]), ...(chance(0.5) ? { feeTo: 'till' } : {}), ...(chance(0.5) ? { collectedAt: old } : {}) } : {}), ...(chance(0.3) ? { closedAt: old, payrollId: 'p' } : {}) };
    add('keeps', history.keeps, t, r, pick([W, W, '']));
  });
  times(60, (k) => {
    const s = { ...sale(0), id: `s${k}`, number: `R-${k}`, customerId: pick(['walk-in', 'c1', null]) }, form = { name: ' Test Patient ', phone: pick(['', '0700 000000']), address: pick(['', 'Plot 1']), fee: pick([0, 3000, '2500', -5]), note: pick(['', 'Call first']) };
    const d = add('deliveryOf', (x, f) => home.deliveryOf(x, f, { id: 'd1', user: { id: 'u1', name: 'Amina' }, branchId: 'main', at: old }), s, form);
    add('deliveryProblem', home.deliveryProblem, form);
    add('riderText', (x) => home.riderText(x, 'Test Pharmacy', fmt), { ...d, ...pick([{}, { feeTo: 'till' }, { status: 'Came back' }]) });
  });
});

area('desk', (add) => {
  const now = '2026-12-30T09:00:00.000Z', at = Date.parse(now), ago = (min) => new Date(at - min * 60000).toISOString();
  const branch = [null, 'main', 'kla'], tills = ['t-1', 'b7f0c1d2-aaaa', 'zz9'];
  const some = (k) => {
    const ids = Array.from({ length: int(0, 8) }, (_, i) => `k${k}-${i}`), when = () => ago(pick([1, 9, 11, 45, 130, 700, 1500, 9000, 46000]));
    const drafts = ids.map((id) => {
      const sentAt = when(), status = pick(['waiting', 'waiting', 'returned', 'paid', 'handed']);
      return { id, kind: chance(0.9) ? 'desk' : 'sale', status, branchId: pick(branch), token: `${pick(['A', 'B', 'K'])}${int(1, 14)}`, till: pick(tills), userId: pick(['u1', 'u2']), userName: pick(['Amina', 'Ben']), sentAt, startedAt: sentAt,
        expiresAt: new Date(Date.parse(sentAt) + 2 * 36e5).toISOString(), total: pick([1000, 2500.5, 12000]), count: 1, ...(chance(0.3) ? { taking: { byId: pick(['u1', 'u3']), by: pick(['Cate', '']), at: when() } } : {}),
        ...(status === 'handed' ? { handedAt: when() } : {}), data: chance(0.9) ? { cart: [{ id: 'p1', qty: int(1, 5) }, ...(chance(0.4) ? [{ id: 'p2', qty: 2, allowExpired: chance(0.3) }] : []), ...(chance(0.4) ? [{ id: 'kit1', qty: 2, kit: { components: [{ productId: 'p1', qty: 3 }, { productId: 'p3', qty: 0.5 }] } }] : [])] } : null };
    });
    const sales = [...ids, `gone${k}`].filter(() => chance(0.45)).map((id, i) => {
      const t = drafts.find((d) => d.id === id), date = ago(pick([0, 3, 50, 800, 2000]));
      return { id: `s${k}-${i}`, number: `R-${i}`, date, branchId: pick(branch), cashier: pick(['Cate', 'Dan']), status: pick(['completed', 'completed', 'refunded']), total: pick([1000, 12000]), items: [{ id: 'p1' }], ...(chance(0.1) ? { returnOf: 's0' } : {}),
        desk: { id, token: t?.token || 'C9', till: t?.till || 't-1', by: t?.userName || 'Eva', byId: t?.userId || 'u1', sentAt: t?.sentAt || ago(60) } };
    });
    return { drafts, sales };
  };
  times(160, (k) => {
    const db = some(k), b = pick(branch), sales = desk.deskSales(db.sales);
    add('deskSales', (l) => [...desk.deskSales(l)].map(([id, s]) => [id, s.id]), db.sales);
    const lists = add('deskLists', (d, l, br) => desk.deskLists({ drafts: d, sales: l }, br, desk.deskSales(l), at), db.drafts, db.sales, b);
    const kept = add('reservedUnits', (w, x) => Object.fromEntries(desk.reservedUnits(w, x)), lists.waiting, pick(['', lists.waiting[0]?.id || '']));
    add('lessReserved', (q, r) => desk.lessReserved(q.map((n) => ({ qty: n })), r).map((x) => x.qty), Array.from({ length: int(0, 4) }, () => pick([0, 2, 5, 10.5, -1])), kept.p1 || pick([0, 3, 100]));
    add('nextToken', (d, l, br, till, last) => desk.nextToken({ drafts: d, sales: l }, { branchId: br, till, last, at: now }), db.drafts, db.sales, b, pick(tills), pick([null, desk.lastToken('A7', now), desk.lastToken('B3', ago(1500))]));
    for (const t of db.drafts.slice(0, 2)) { add('takenBy', (x, u) => desk.takenBy(x, { id: u }, at), t, pick(['u1', 'u9'])); add('isExpired', (x) => desk.isExpired(x, at), t); }
    add('oldTokens', (d) => desk.oldTokens({ drafts: d }, at).map((x) => x.id), db.drafts);
    add('deskReport', (d, l, br, from) => { const r = deskReport({ drafts: d, sales: l }, br, from, at); return { ...r, byCashier: r.byCashier.map(({ cashier, paid, total, average }) => ({ cashier, paid, total, average })) }; }, db.drafts, db.sales, b, ago(pick([540, 2000, 50000])));
    for (const s of [...sales.values()].slice(0, 1)) add('soldBy', desk.soldBy, s);
  });
  for (const s of [null, {}, { cashierDesk: {} }, { cashierDesk: { hours: 3, branches: { main: now } } }, { cashierDesk: { hours: '1.5', branches: { kla: now } } }, { cashierDesk: { hours: 30 } }]) {
    add('deskHours', desk.deskHours, s);
    for (const b of branch) for (const f of [{ cashierDesk: true }, {}]) add('deskOn', desk.deskOn, f, s, b);
    if (s) for (const b of branch) for (const on of [true, false]) add('withDesk', (x, br, o) => desk.withDesk(x, br, o, now), s, b, on);
  }
  for (const q of ['a12', ' A 012 ', 'I3', 'b-7', 'A12345', '', null, 'S-ABC234', 's abc234', 'SABC234', 'S-ABC10I', 'A0']) { add('asToken', desk.asToken, q); add('asSlipCode', asSlipCode, q); }
  for (const m of [null, 0, 0.4, 1, 59.4, 59.6, 60, 135.5, 1439, 1440, 3000, 90000]) add('minutesText', minutesText, m);
  times(60, (k) => add('slipCode', slipCode, pick([`k${k}`, `${k}f3c1a9e-7b2d-4c11-9a0e-${k * 7919}`, 'é✓']) ));
  add('deskRecord', (snap, o) => desk.deskRecord(snap, o), { id: 'd1', cart: [{ id: 'p1', qty: 2 }], discount: 500 }, { user: { id: 'u1', name: 'Amina' }, branchId: null, mode: 'retail', token: 'A1', till: 't-1', total: 1500, customerName: '', hours: 2, at: now });
});

area('deliveries', (add) => {
  times(260, (k) => {
    const ids = ['p1', 'p2', 'p3'], lot = () => pick(['b1', 'b2', 'b3', '']), moves = [], purchases = [];
    times(1 + (k % 3), (n) => {
      const number = `GRN-${n}`, invoice = pick(['', `INV ${n}`, ' 77 ']), items = times(1 + (n % 3) + 1, () => ({ productId: pick([...ids, '']), name: 'Test medicine', qty: pick([10, 2.5, '4', 0, 0.1]), cost: pick([100, '50', null]), batch: pick([' A1 ', null]), expiry: pick(['2027-01-01', '']), batchId: lot() })) || [];
      const p = { id: `d${n}`, number, invoice, date: pick(['2026-12-01', '2025-01-01']), branchId: pick(['main', '', 'kla']), items: Array.isArray(items) ? items : [], ...(chance(0.1) ? { imported: true } : {}), ...(chance(0.1) ? { stockChecked: 'Amina' } : {}), stockIds: [] };
      p.items.forEach((i, j) => {
        if (chance(0.3)) return;
        const m = { id: `m${n}-${j}`, productId: i.productId, batchId: i.batchId, qty: pick([Number(i.qty), 1, 0.2]), type: pick(['Purchase', 'Purchase', 'Purchase edit', 'Sale']), ref: pick([invoice || number, number, 'old']), branchId: p.branchId };
        moves.push(m);
        if (chance(0.6)) p.stockIds.push(m.id);
      });
      purchases.push(p);
    });
    add('missingStock', dstock.missingStock, purchases[0], moves);
    add('deliveriesMissing', (p, m, w) => [...dstock.deliveriesMissing(p, m, w)], purchases, moves, pick(['', '2026-06-01']));
    if (k % 3) return;
    const ch = (t) => (r) => ({ t, id: r.id, at: '2026-12-01', ...(chance(0.05) ? { deleted: true } : { rec: r }) });
    const all = [...['b1', 'b2', 'b3'].map((id) => ({ id })).map(ch('batches')), ...purchases.map(ch('purchases')), ...moves.map(ch('movements')), ch('sales')({ id: 's1' })];
    let n = 0;
    add('resendOrder', (c) => { n = 0; return dstock.resendOrder(c, () => `x${++n}`).map((x) => [x.ch.t, x.ch.id, x.txn]); }, all);
  });
});

area('access', (add) => {
  add('tables', () => TABLES);
  add('groups', () => access.PERMISSIONS);
  add('costPermissions', () => access.COST_PERMS);
  add('features', () => access.FEATURES.map(([k, l]) => [k, l]));
  add('permsVersion', () => access.PERMS_VERSION);
  for (const l of [null, {}, { wholesale: false, cashierDesk: true }, { cashierDesk: false, ai: true }]) add('featureSet', (x) => access.featureSet({ license: x ? [{ features: x }] : [] }), l);
  const role = (id, version) => ({ id, name: pick(['', 'Named role']), permissions: access.ALL_PERMISSIONS.filter(() => chance(pick([0.2, 0.6]))), ...(version ? { permsVersion: version } : {}), ...(chance(0.4) ? { maxDiscount: pick(['', 0, 10, '12.5', -1, 'x']) } : {}) });
  times(200, () => {
    const id = pick(['admin', 'manager', 'pharmacist', 'dispenser', 'cashier', 'night']), roles = [role(id, int(0, 6)), ...(chance(0.3) ? [role('other', int(0, 5))] : [])];
    add('permissionsOf', (r, who) => [...access.permissionsOf({ roles: r }, who)].sort(), roles, pick([id, id, 'other', 'cashier']));
    add('rolesOf', (r) => access.rolesOf({ roles: r }).map((x) => [x.id, x.name, !!x.builtIn]), roles);
    add('maxDiscountOf', (r, who) => access.maxDiscountOf({ roles: r }, who), roles, id);
    add('seesCosts', (r, who) => { const can = access.permissionsOf({ roles: r }, who); return access.seesCosts((p) => can.has(p)); }, roles, id);
  });
});

// The menu's pages and how they fold are inside src/App.tsx, which Node can't import: read from its text
const app = fs.readFileSync(new URL('../../../src/App.tsx', import.meta.url), 'utf8');
const nav = app.slice(app.indexOf('const NAV = ['), app.indexOf('MENU_PAGES.push(')).replace(/<P\.[^\n]*?\/>/g, 'null').replace(/(\['\/[^']*', '[^']*'), \w+/g, '$1, null');
const NAV = new Function(`${stripTypeScriptTypes(nav)}; return NAV;`)();
const fold = app.slice(app.indexOf('export function menuOf('), app.indexOf('MENU.nav = NAV')).replace('export ', '');
const menuOf = new Function('hubOf', 'ACCOUNT_ONLY', `${stripTypeScriptTypes(fold)}; return menuOf;`)((to) => HUBS.find(([, , l]) => l.includes(to)), ['/device', '/appearance']);

area('menu', (add) => {
  const pages = NAV.flatMap((g) => g.items.map(([to]) => to));
  add('nav', () => NAV.map((g) => [g.group || '', g.items.map(([to, label, , , badge, , perm, feat]) => [to, label, badge, [].concat(perm || []).join('|'), feat || null])]));
  add('hubs', () => HUBS.map(([n, , l]) => [n, l]));
  add('viewOf', () => VIEW_OF);
  add('tabSets', () => side.TAB_SETS);
  add('barPages', () => landing.BAR_CHOICES.map(([to, label, perm]) => [to, label, [].concat(perm || []).join('|')]));
  add('everyday', () => landing.EVERYDAY);
  const flat = (menu) => menu.map((g) => [g.group || '', g.items.map((it) => [it[0], it[1], it[4] || null, it[8] || [it[0]]])]);
  const mine = (can) => NAV.map((g) => ({ ...g, items: g.items.filter((it) => !it[6] || [].concat(it[6]).some((p) => can.includes(p))) })).filter((g) => g.items.length);
  times(120, () => {
    const role = pick(['admin', 'manager', 'pharmacist', 'dispenser', 'cashier', 'night']), built = access.DEFAULT_ROLES.find((r) => r.id === role);
    const can = built && chance(0.6) ? built.permissions : access.ALL_PERMISSIONS.filter(() => chance(0.5));
    const here = pick(pages), settings = pick([{}, {}, { roleMenus: { [role]: times(int(0, 5), () => pick(pages)) } }]);
    add('homeFor', (r, c) => landing.homeFor(r, (p) => c.includes(p)), role, can);
    add('chosenTabs', (ch, c, off) => { const t = landing.chosenTabs(ch, (p) => c.includes(p), (p) => p !== off); return [t.left.map((x) => x[0]), t.sell, t.right.map((x) => x[0])]; }, chance(0.4) ? [] : times(int(1, 5), () => pick(landing.BAR_CHOICES)[0]), can, pick(pages));
    add('menu', (c, r, st, at) => { const x = landing.shortMenu(side.officeMenu(menuOf(mine(c), (p) => c.includes(p))), side.firstPages(r, st), at); return [flat(x.menu), x.hidden]; }, can, role, settings, here);
  });
  for (const b of ['low', 'kits', 'transfers', 'chat', 'desk', 'update', 'expiry', 'junk']) for (const n of [0, 1, 4]) for (const expired of [0, 2]) { add('countText', side.countText, b, n, { expired }); add('isUrgent', side.isUrgent, b, { expired }); }
  times(30, () => add('barBadges', side.barBadges, times(int(1, 4), () => pick(landing.BAR_CHOICES)[0]).filter((x, i, a) => a.indexOf(x) === i), ['low', 'expiry', 'kits', 'chat', 'transfers'].filter(() => chance(0.7))));
});

area('dashboard', (add) => {
  const at = (days = 70) => new RealDate(NOW - int(0, days * 24 * 60) * 6e4).toISOString(), who = () => pick(['Amina', 'Ben', 'Cara', '']);
  const place = () => pick([{}, {}, { branchId: 'main' }, { branchId: 'kla' }]), cost = { m1: 100, m2: 250, m3: 40.5 }, lots = { b1: 90, b2: 0 };
  const types = ['Sale', 'Sale', 'Sale', 'Sale', 'Purchase', 'Sale edit', 'Refund', 'Purchase edit', 'Adjustment', 'Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off', 'Transfer out'];
  const moves = (n) => times(n, (i) => {
    const type = pick(types), qty = ['Purchase', 'Refund'].includes(type) ? int(1, 60) : ['Sale', 'Expired write-off'].includes(type) ? -int(1, 12) : int(-15, 15);
    return { id: `x${i}`, productId: `m${int(1, 3)}`, batchId: pick([null, 'b1', 'b2']), type, qty, date: at(), user: who(), ref: pick(['', `S-${int(1, 30)}`]), ...place(), ...(chance(0.5) ? { reason: pick([...Object.keys(Object.fromEntries(control.STOCK_REASONS)), '']) } : {}) };
  });
  const products = (o) => Object.entries(o).map(([id, c]) => ({ id, cost: c }));
  const costOf = control.costLookup(products(cost), products(lots));
  times(60, (i) => {
    const list = moves(i < 4 ? i : int(5, 60)), branchId = pick([null, 'main', 'kla']), when = '2026-12-30';
    if (chance(0.5)) for (const qty of [4, chance(0.7) ? -4 : -3]) list.push({ productId: 'm1', batchId: qty > 0 ? 'b1' : 'b2', type: 'Adjustment', reason: 'reassign', ref: 'RA-1', qty, date: at(5), user: 'Ben' });
    add('shrinkage', (l, from, br) => control.shrinkage(l, { from, costOf, branchId: br }), list, pick(['', '2026-12-01']), branchId);
    add('weeklyBuySell', (l, d, n, br) => control.weeklyBuySell(l, { costOf, today: d, weeks: n, branchId: br }), list, when, pick([8, 4]), branchId);
    add('deliveryGap', (l, d, n, br) => control.deliveryGap(l, { today: d, minDays: n, branchId: br }), list, when, pick([7, 1, 0, 30]), branchId);
    const sums = {}; for (const m of list) if ((m.branchId || 'main') === 'main') { const k = m.batchId || 'lb-' + m.productId; sums[k] = (sums[k] || 0) + m.qty; }
    for (const k of Object.keys(sums)) if (chance(0.2)) sums[k] -= int(1, 5); // from before this device's records
    const o = add('oversold', (l, since, bal) => over.oversold(l, { since, balance: (k) => bal[k] || 0 }), list, pick(['', '2026-12-16']), sums);
    for (const x of o) add('soldByText', over.soldByText, x.sales);
    add('adjustmentBurst', control.adjustmentBurst, list, 'Ben', new RealDate(NOW).toISOString(), pick([60, 60 * 24 * 20]));
  });
  for (const code of ['', 'damaged', 'other', 'reassign', 'found', 'something']) { add('reasonLabel', control.reasonLabel, code); for (const note of [null, '', ' broken ']) { add('reasonNote', control.reasonNote, code, note); add('reasonReady', control.reasonReady, code, note); } }
  for (const v of [undefined, '', 0, '0', 20000, -5, 'x']) for (const loss of [0, 20001, 50001]) add('needsApproval', (l, s) => control.needsApproval(l, s, { role: 'cashier' }), loss, { stockLossLimit: v });
  for (const orderDay of [undefined, '', 0, '1', 3, 6, 9]) for (const d of ['2026-12-27', '2026-12-30']) for (const orders of [[], [{ date: '2026-12-28T08:00:00Z' }], [{ createdAt: '2026-12-23' }]]) add('orderDue', control.orderDue, { orderDay }, d, orders);

  for (const v of [undefined, '', 0, 12.5, '7', 90, 'x', -3]) add('miniSize', mini.miniSize, { miniCount: v });
  times(40, () => {
    const meds = times(int(0, 25), (i) => ({ id: `p${i}`, name: `Medicine ${String(i).padStart(2, '0')}`, stock: int(-1, 9), sold: int(0, 6) * int(0, 9), value: int(0, 5) * 1000 }));
    const items = times(int(0, 20), () => ({ productId: `p${int(0, 25)}`, at: at(60), ...place() }));
    add('miniCount', (m, it, size) => mini.pickMini(m, { sold: new Map(m.map((p) => [p.id, p.sold])), value: (p) => p.value, counted: mini.lastCounted(it, 'main'), today: '2026-12-30', size }).map((p) => p.id), meds, items, pick([10, 5]));
  });

  const d0 = '2026-12-30', d1 = '2026-12-29';
  const sale = () => ({ id: `s${int(1, 1e6)}`, date: at(2), total: int(1, 90) * 500, cashier: who(), ...place(), ...(chance(0.1) ? { status: 'refunded' } : {}), ...(chance(0.1) ? { returnOf: 's1' } : {}), ...(chance(0.2) ? { desk: { by: 'Dora' } } : {}),
    ...pick([{ payment: 'Cash' }, { payment: 'MTN MoMo' }, { payment: 'Split', payments: [{ method: 'Airtel Money', type: 'other' }] }, { payment: 'Card', momo: { txid: 'T1', confirmed: true } }, { payment: 'Mobile Money', momo: { txid: 'T2' } }, { momo: { confirmed: true } }]) });
  times(50, () => {
    const sales = times(int(0, 25), sale), br = pick([undefined, 'main', 'kla']);
    add('staffBoard', board.staffBoard, sales, pick([d0, d1]), br);
    add('momoCheck', board.momoCheck, sales, pick([d0, d1]));
    const shifts = times(int(0, 6), () => { const openedAt = at(1); return { user: who(), openedAt, ...place(), ...(chance(0.5) ? { closedAt: new RealDate(Date.parse(openedAt) + 36e5).toISOString() } : {}) }; });
    add('whoIsIn', board.whoIsIn, shifts, d0, br);
    add('tempsMissing', (l, b, d) => morning.tempsMissing(l, b, d, dayOf), times(int(0, 3), () => ({ at: at(2), ...place() })), 'main', d0);
    add('yesterdayOpen', (c, s, b, y) => morning.yesterdayOpen(c, s, b, y, dayOf), times(int(0, 3), () => ({ day: pick([d1, '2026-12-28', '2026-12']), ...pick([{}, { open: true }, { open: false }]), ...place() })), sales, 'main', d1);
  });

  for (const [p] of dash.PERIODS) for (const d of ['2026-12-30', '2026-01-01', '2026-03-31', '2028-02-29', '2026-08-31', '2026-07-01']) add('periodRange', (x, y) => dash.periodRange(x, new RealDate(`${y}T10:00:00Z`)), p, d);
  times(40, () => {
    const sales = times(int(0, 20), () => ({ date: at(20), items: times(int(1, 3), () => ({ name: `Med ${int(1, 9)}`, qty: int(1, 9), price: int(1, 40) * 50, cost: int(0, 30) * 50 })) }));
    add('topMedicines', dash.topMedicines, sales, '2026-12-15', d0, pick(['amount', 'qty', 'profit']), pick([5, 10]));
    const meds = times(int(0, 12), (i) => ({ id: `p${i}`, name: `Med ${i}`, stock: int(0, 30), reorder: pick([0, 0, 5, 12]), cost: pick([0, 100, 250]), lots: times(int(0, 3), () => ({ qty: int(-1, 20), cost: int(0, 9) * 20, expiry: pick(['', day(-40, 400), day(-40, 60)]) })) }));
    add('stockHealth', (list, warn) => dash.stockHealth(list, (id) => list.find((p) => p.id === id).lots, warn), chance(0.3) ? meds.map((p) => ({ ...p, lots: p.lots.filter((b) => !b.expiry || b.expiry > '2027-06') })) : meds, pick([90, 30]));
  });
});

area('till', (add) => {
  const ids = ['main', 'kla', 'none'];
  times(60, () => {
    const p = { price: pick([0, 500, 1250.5, '900', null]), reorder: pick([0, 10, '5', null]), ...(chance(0.7) ? { branchPrice: { kla: pick([0, 700, '650', '', -5, 'x', null]) }, branchReorder: { kla: pick([0, 3, '8', '', -1, 'x', null]) } } : {}) };
    const s = { branchPrices: pick([true, false, undefined]) };
    for (const b of ids) { add('retailAt', branchRules.retailAt, p, b, s); add('reorderAt', branchRules.reorderAt, p, b); }
  });
  for (const own of [undefined, {}, { open: '08:00', close: '20:00' }, { open: '18:00', close: '02:00' }, { open: '8:00', close: '25:00' }, { open: '09:30' }, { open: '10:00', close: '10:00' }]) for (const closingTime of [undefined, '', '21:00', 'late']) {
    const s = { closingTime, branchHours: { kla: own } };
    for (const b of ['main', 'kla']) { const h = add('hoursOf', branchRules.hoursOf, s, b); for (const t of ['01:59', '02:00', '08:00', '13:15', '19:59', '20:00', '23:30']) add('openNow', (x, at) => branchRules.openNow(x, new RealDate(`2026-12-30T${at}:00Z`)), h, t); }
  }
  for (const v of [undefined, null, '', 0, 'x', 100000, '250000', -1]) for (const total of [0, 99999, 100000, 250000, 4999999, 5000000, 9e6]) add('largeCash', largeCash, total, { cashConfirmAbove: v });
  for (const o of [{ productId: 'p1', name: 'Coartem' }, { name: '  zinc syrup ' }, { name: '' }, { productId: '', name: ' ' }, { name: 'x'.repeat(150), qty: 0 }, { productId: 'p2', qty: '3', user: 'Amina', branchId: 'kla', reason: 'none' }, { name: 'a', qty: -4 }])
    add('missedNote', (x) => { try { const r = { ...missed.missedNote(x) }; delete r.id; delete r.date; return r; } catch (e) { return { error: e.message }; } }, o);
  for (const c of [undefined, { on: false }, { on: true }, { on: true, days: 30, pct: 20, cashiers: true }, { on: true, days: '20', pct: '12.5' }, { on: true, days: 0 }, { on: true, days: '', pct: 10 }, { on: true, pct: 100 }, { on: true, days: 400 }]) {
    const rule = add('clearanceRule', clearance.clearanceRule, { clearance: c });
    times(14, () => add('clearanceFor', clearance.clearanceFor, rule, times(int(0, 3), () => ({ qty: int(1, 30), ...pick([{}, { expiry: '' }, { expiry: day(-3, 60) }, { expiry: day(0, 45) }]) }))));
  }
  times(60, () => add('clearancePrice', clearance.clearancePrice, pick([0, int(1, 9000), 333.33, 12.345]), pick([0, int(1, 9000), 250]), pick([15, 12.5, 50, 99])));
  times(40, () => {
    const batches = Object.fromEntries(['a', 'b'].map((id) => [id, times(int(0, 3), (n) => ({ id: `${id}${n}`, qty: int(-2, 20), batch: `B${n}`, expiry: pick(['', day(-5, 90), day(0, 90)]) }))]));
    add('basketSplit', (cart, b) => Object.fromEntries(clearance.basketSplit(cart, (l) => b[l.id])), times(int(1, 2), (n) => ({ id: ['a', 'b'][n], qty: int(0, 25), ...(chance(0.2) ? { kit: {} } : {}), ...(chance(0.3) ? { allowExpired: true } : {}) })), batches);
  });
  times(40, () => {
    const notes = times(int(0, 25), () => ({ productId: pick([null, null, 'p1', 'p2']), name: pick(['Zinc', 'zinc ', 'ORS', 'Eye drops']), qty: pick([1, 2, '3', 0, null]), date: `2026-12-${int(10, 30)}T08:00:00.000Z`, ...pick([{}, { branchId: 'main' }, { branchId: 'kla' }]), ...(chance(0.1) ? { deleted: true } : {}) }));
    const o = { since: pick(['', '2026-12-20']), branchId: pick([null, 'main', 'kla']) };
    add('lostDemand', (n, x) => [...missed.lostDemand(n, x)], notes, o);
    add('unstockedAsks', missed.unstockedAsks, notes, o);
  });
});

area('medicines', (add) => {
  const money = [0, 95, 100, 130, 1249, 1250, 1251, 1275.5, '1300', '', null, 'x', -50];
  for (const v of money) for (const c of [0, 1200, 1299, '1400']) for (const s of [{}, { priceRound: 50 }, { priceRound: 50, roundTyped: true }, { priceRound: '500', roundTyped: true }, { priceRound: 1, roundTyped: true }])
    add('typedPrice', pricelog.typedPrice, v, s, c);
  const med = () => ({ id: 'p1', name: pick(['Calmex', '']), price: pick(money), wholesale: pick(money), cost: pick(money) });
  times(80, () => add('priceDiff', pricelog.priceDiff, pick([null, med(), med(), med()]), pick([null, med(), med(), med()])));
  for (const h of ['', '#/', '#/add-stock', '/quick-edit?q=a', '#/inventory', 'stock-card', '/branches/x', '#/shelves']) add('howOf', pricelog.howOf, h);
  times(60, () => {
    const p = { id: 'p1', price: 500, reorder: pick([0, 10]), ...pick([{}, { branchReorder: { kla: pick([0, 5, '7', '']) } }, { branchReorder: { main: 3, kla: 4 } }]), ...pick([{}, { branchPrice: { kla: 700 } }]) };
    const b = pick(['main', 'kla']), v = pick([0, 5, 12, '', null, 'x', -1, '30']);
    add('withBranchReorder', branchRules.withBranchReorder, p, b, v);
    add('withBranchPrice', branchRules.withBranchPrice, p, b, v);
    add('setReorderHere', branchRules.setReorderHere, p, b, int(0, 40));
  });
  const packsList = [[], [{ name: 'Strip', size: 10 }], [{ name: 'strip', size: 15 }, { name: 'Box', size: 100 }], [{ name: 'Box', size: 30 }, { name: 'Bunch', size: 7 }], [{ name: 'Glass', size: 6 }], [{ name: '', size: 20 }, { name: 'One', size: 1 }]];
  for (const list of packsList) {
    const p = { unit: pick(['Tablet', 'Box', '']), packs: list };
    add('unitPresets', (x) => packs.unitPresets(x).map((k) => ({ name: k.name, size: k.size || 0, note: k.note || '' })), p);
    for (const q of [0, 1, 3, 5, 6, 7, 29, 30, 31, 100, 101, 250.5, 300, -45]) add('packText', counting.packText, p, q);
    for (const c of [0, 1, 3, 4, 12, 30, 150]) for (const s of [0, 5, 28, 90, 300, 310, 420, 1000]) add('packSlip', (x, a, b) => { const r = counting.packSlip(x, a, b); return r && { pack: r.pack.name, units: r.units }; }, p, c, s);
  }
  times(40, () => {
    const moves = times(int(0, 12), (i) => ({ id: 'm' + i, productId: pick(['p1', 'p1', 'p2']), branchId: pick(['main', 'kla', undefined]), qty: pick([5, -2, -1.5, 0.1, 0.2, 30]), date: `2026-12-${int(10, 28)}T08:00:00.000Z`, type: 'Sale' }));
    const db = { movements: moves, ...pick([{}, { _window: { W: '2026-12-15', stock: [{ product: 'p1', branch: 'main', qty: 12.5 }, { product: 'p1', branch: 'kla', qty: '4' }, { product: 'p1', qty: 0.1 }, { product: 'p2', qty: 9 }] } }]) };
    add('stockLedger', ledger.stockLedger, db, { productId: 'p1', branchId: pick(['main', 'kla']), whole: chance(0.2) });
  });
  for (const [code] of control.STOCK_REASONS) for (const n of ['', '  fell ', null]) { add('reasonNote', control.reasonNote, code, n); add('reasonReady', control.reasonReady, code, n); }
  times(30, () => add('lossOf', control.lossOf, times(int(0, 5), () => ({ qty: int(-20, 10), cost: pick([0, 50, 120.5, 900]) }))));
  times(20, () => add('adjustmentBurst', control.adjustmentBurst, times(int(0, 15), () => ({ type: pick(['Adjustment', 'Adjustment', 'Sale']), user: pick(['Amina', 'Joel']), date: `2026-12-30T0${int(7, 8)}:${int(10, 59)}:00.000Z` })), 'Amina', '2026-12-30T09:00:00.000Z'));
});

area('delivery', (add) => {
  for (const f of ['Tablets', 'Capsules', 'Sachets', 'Syrups', 'Suspensions', 'Injectables', 'Drops', 'Creams', 'Ointments', 'Others', '', null]) add('unitForForm', buying.unitForForm, f);
  const amount = ['', '0', '1', '3', '10', '2.5', '7', '1200', '11500', '9300.505', '0.335'];
  for (const n of [...amount, null, 4333.3333, 1.005, -2.5, 1000000]) add('numOrBlank', buying.numOrBlank, n);
  const line = () => ({ productId: pick(['p1', 'p2', '__new__', '']), qty: pick(amount), cost: pick(amount), total: pick(amount), price: pick(['', '500', '60']), was: pick(['', '450']), by: pick(['total', 'unit']), auto: chance(0.5), recvSize: pick([1, 10, '30', '', 100]), recvPack: '' });
  const money = (l) => ({ qty: String(l.qty ?? ''), cost: String(l.cost ?? ''), total: String(l.total ?? ''), by: l.by });
  times(150, () => { const l = line(); add('unitCost', buying.unitCost, l); add('baseCost', buying.baseCost, l); add('lineTotal', buying.lineTotal, l); });
  times(250, () => add('editLine', (l, x) => money(buying.editLine(l, x)), line(), pick([{ qty: pick(amount) }, { total: pick(amount) }, { cost: pick(amount) }, { recvPack: 'Box', recvSize: pick([10, 30, 100]) }, { price: pick(['', '700']) }])));
  const names = ['Losacar-H Tabs 30s', 'Furosemide 40mg 10x10', "Panadol 100's", 'Amoxil 500mg caps', 'Zinc 20mg 10 x 14 tabs', 'Drip 5x2 ml', 'ORS 1s', 'Syrup 100ml', '', null, '3 X 4mg', 'Pack 2000s', '12 x 100 pcs'];
  for (const n of names) add('packSizeInName', review.packSizeInName, n);
  const costs = [0, 28, 40, 60, 95, 100, 104.9, 105, 106, 199, 200, 383, 1200, 3100, 11500];
  for (const a of costs) for (const b of costs) { add('costUp', review.costUp, a, b); add('farFrom', review.farFrom, a, b); add('guessPackSize', review.guessPackSize, { cost: a, lastCost: b, sizes: pick([[], [1], [10, 100], [30], [7]]), names: [pick(names), pick(names)] }); }
  const meds = [{ id: 'p1', name: 'Losacar-H Tabs', unit: 'Tablet', cost: 383, price: 600, packs: [] }, { id: 'p2', name: 'Calmex 10x10', unit: '', cost: 30, price: 60, packs: [{ name: 'Strip', size: '10' }, { name: 'Box', size: 100 }] }, { id: 'p3', name: 'Zinco', cost: 4000, price: 0 }];
  const recv = () => ({ productId: pick([null, 'p1', 'p2', 'p3', 'gone']), name: pick(['Losacar', 'Calmex', '']), invoiceName: pick([undefined, 'Tabs 30s']), cost: pick(costs), price: pick([0, 60, 600, 15000]) });
  times(120, () => add('packCostSlips', (ls, ms) => review.packCostSlips(ls, new Map(ms.map((x) => [x.id, x]))), times(int(1, 4), recv), meds));
  const bought = () => ({ id: 'g' + int(1, 9), supplierId: pick(['s1', 's2']), invoice: pick(['INV-1', 'inv 1', '', 'A/22']), number: 'GRN-' + int(1, 9), date: `2026-1${int(0, 2)}-${int(10, 28)}`, markup: pick([undefined, 0, 25, '40', '']),
    items: times(int(0, 3), () => ({ productId: pick(['p1', 'p2', 'p3']), name: 'x', qty: pick([5, 10, 60, '100']), invoiceName: pick([undefined, 'Calmx tab', 'LOSACAR H']), pack: pick([undefined, { name: 'Box', size: 100 }, { name: 'Strip', size: '10' }]) })) });
  times(200, () => {
    const lines = times(int(1, 4), () => ({ productId: pick([null, 'p1', 'p2', 'p3']), name: pick(['Losacar', 'Calmex', 'Zinco']), qty: pick([1, 20, 60, 500, 1500]), cost: pick(costs), price: pick([0, 60, 600, 6000]), expiry: pick(['', '2026-12-29', '2027-02-28', '2028-06-30']) }));
    const x = { lines, purchases: times(int(0, 4), bought), supplierId: pick(['', 's1', 's2']), supplierName: pick(['', 'Alpha Medics']), invoice: pick(['', 'INV 1', 'a22']), date: pick(['2026-12-30', '2026-12-20', '2026-12-29', '2027-01-02']), today: '2026-12-30', total: pick([0, 9300, 11500]), invoiceTotal: pick([undefined, '', '9300', 12000]), dateRead: chance(0.4) };
    add('deliveryReview', (o, ms) => review.deliveryReview({ ...o, products: new Map(ms.map((p) => [p.id, p])) }, { money: (n) => 'UGX ' + Math.round(n), date: (d) => d }), x, meds);
  });
  times(100, () => {
    const list = meds.map((m, i) => ({ ...m, barcode: ['7010001', '4006381333931', ''][i] })), lines = [{ key: 'a', productId: 'p1', name: 'Losacar', qty: pick(['2', 3]) }, { key: 'b', productId: 'p2', name: 'Calmex', qty: pick(['1', '', 2.5]) }, { key: 'c', productId: '', name: 'n', qty: '4' }];
    add('scans', (ls, ps, codes) => { let state = scanCheck.emptyCheck(); const said = []; for (const c of codes) { const r = scanCheck.scanInto(state, ls, ps, c); state = r.state; said.push([r.text, r.line ? r.line.key : null]); } return { said, sum: scanCheck.checkSummary(state, ls) }; },
      lines, list, times(int(0, 6), () => pick(['7010001', '4006381333931', '(01)04006381333931(17)310200(10)NEW9', '999000', ' 7010001 '])));
  });
  const shelf = ['Paramol 500mg Tabs', 'Paramol 250mg Syrup', 'Calmex 500mg Tabs', 'Amoxicillin 500mg Caps', 'Amoxicillin 250mg Caps', 'Losartan 50mg', 'Coartem 80/480', 'Zinco Syrup 100ml', 'Diclofenac Gel'].map((name, i) => ({ id: 'm' + i, name, generic: pick(['', 'paracetamol']), stock: pick([0, 10, 50]), ...(i === 2 ? { aliases: ['Kalmex'] } : {}) }));
  for (const n of ['PARAMOL 500MG TABLETS x100', 'Paramol', 'Paramol 125mg', 'Amox 500', 'amoxyl caps 250mg', 'Calmx 500 tabs', 'Kalmex 500mg', 'Coartem 80/480 6x4', 'coartem 20/120', 'Losartan 50 mg', 'Losatran 50mg', 'Zinco syr', 'Diklofenac gel', 'Unknown Cream', '', 'pcm 500mg'])
    for (const o of [{}, { learned: { 'unknown|': 'm8' } }, { alt: 'Paramol 500mg' }]) add('rankProducts', (name, ps, x) => naming.rankProducts(name, ps, { ...x, ...(x.learned ? { learned: new Map(Object.entries(x.learned)) } : {}) }).map((r) => ({ id: r.p.id, sure: !!r.sure, why: r.why || '' })), n, shelf, o);
  const sups = ['Sample Wholesalers Ltd', 'Alpha Medics (U) Limited', 'Beta Pharmaceuticals', 'Joint Medical Store', 'JMS'].map((name, i) => ({ id: 's' + i, name }));
  for (const n of ['SAMPLE WHOLESALERS (U) LIMITED', 'Sampel Wholesaler', 'Alfa Medics', 'beta pharm', 'Beta', 'JMS', 'Joint Medical Stores', 'Medical', 'Uganda Ltd', '', 'Gamma']) add('matchSupplier', (a, b) => naming.matchSupplier(a, b)?.id ?? null, n, sups);
  times(30, () => add('learnedNames', (l) => Object.fromEntries(naming.learnedNames(l)), times(int(0, 6), bought)));
  for (const batch of ['', 'PC2405', 'PC24O5', 'NEW77']) for (const expiry of ['', '2028-03-30', '2029-05-30']) for (const check of [[], ['batch'], ['expiry'], ['batch', 'expiry']]) for (const last of [null, { batch: 'PC2405', expiry: '2028-03-30' }, { batch: 'Y', expiry: '2025-01-30' }, { batch: 'Z', expiry: '' }])
    add('fillFromLast', naming.fillFromLast, { batch, expiry, check }, last, '2026-12-30');
  for (const d of ['2028-06', '06/28', 'Jun 2028', '30 Jun 2028', '15/07/2027', '2028-6-3', '', '02/2028', 'Dec-27', '31.01.2028', '13/2028', 'sept 28', '2028/6', 'SEPTEMBER 2029', null]) add('normDate', (x) => normDate(x), d);
  for (const d of ['2026-12-20', '2026-12-27', '2026-12-26', '2026-12-30', '2027-01-04', '', 'x']) add('oldDeliveryDays', (x, t) => oldDeliveryDays(x, t), d, '2026-12-30');
  for (const v of [undefined, null, '', 'x', 0, 0.3, 0.6, 0.849, 0.85, '0.9', 1]) add('confidenceOf', confidenceOf, v);
  times(80, () => {
    const l = { productId: pick(['', 'p1']), ...(chance(0.85) ? { read: { name: 'x', ...(chance(0.3) ? { ok: true } : {}), check: pick([undefined, [], ['qty'], ['batch', 'expiry'], ['pack', 'name']]), unclear: chance(0.3), alt: pick([undefined, { qty: 2 }, { name: 'Calmex', batch: 'B7' }]), why: pick([undefined, { batch: 'read 2 ways' }]) } } : {}) };
    add('needsCheck', drafts.needsCheck, l);
    if (l.read) add('checkText', drafts.checkText, l.read);
  });
});

// What the till asks before a sale: credit limits, allergies and interactions, refills, insurers, and what a kit needs
area('counter', (add) => {
  const sum = () => pick([0, int(1, 200000), 1000, 1000.5, 999.5]);
  times(300, () => add('overLimit', overLimit, { limit: pick([0, 1000, 50000, '50000', '', null, -5]), owed: pick([0, sum(), -sum()]), total: sum(), tendered: pick([0, '', sum(), -100]) }));
  const drugs = [['Warfa 5mg', 'Warfarin'], ['Painex 50mg', 'Diclofenac'], ['Brufen-like', 'Ibuprofen'], ['Metro 200mg', 'Metronidazole'], ['Amoxy 500', 'Amoxicillin'], ['Cefa', 'Cefalexin'], ['Septra', 'Co-trimoxazole'],
    ['Metho', 'Methotrexate'], ['Blue one', 'Sildenafil'], ['Heart spray', 'Glyceryl trinitrate'], ['Rifa', 'Rifampicin'], ['Plan B', 'Levonorgestrel'], ['Trama', 'Tramadol'], ['Fluox', 'Fluoxetine'], ['Lisi', 'Lisinopril'],
    ['Spiro', 'Spironolactone'], ['Simva', 'Simvastatin'], ['Clari', 'Clarithromycin'], ['Cipro', 'Ciprofloxacin'], ['Antacid gel', 'Magnesium hydroxide'], ['Theo', 'Theophylline'], ['Lith', 'Lithium carbonate'], ['Valium-like', 'Diazepam'],
    ['Morph', 'Morphine'], ['Quin', 'Quinine'], ['Vitamin C', ''], ['Painex Gel', 'Diclofenac'], ['ZINC (20mg)', 'Zinc sulphate']].map(([name, generic], n) => ({ id: `d${n}`, name, generic, category: '' }));
  const notes = ['', 'none', 'NKDA', 'Penicillin', 'sulfa drugs', 'aspirin: swelling', 'Metronidazole - rash', 'allergic to quinine and tramadol', 'Known allergy: diclofenac', 'cef', 'no known allergies', 'warfa'];
  times(400, () => add('safetyCheck', safetyCheck, times(int(0, 5), () => ({ id: pick(drugs).id })), drugs, pick([null, { name: 'Test Client', allergies: pick(notes) }, { name: '', allergies: pick(notes) }])));
  times(120, () => {
    const r = pick([{}, { refillsAllowed: pick([0, 1, 3, '2', '', null]), refillsUsed: pick([undefined, 0, 1, '2', 5]) }]);
    r.status = pick(['Pending', 'Dispensed', 'Completed', 'Cancelled', undefined]);
    r.refillDays = pick([0, '', 30, '30', null]);
    for (const f of ['refillsLeft', 'canRecordRefill', 'reminderActive']) add(f, refills[f], r);
  });
  times(80, () => {
    const insurers = times(int(0, 3), (n) => ({ id: `i${n}`, name: `Insurer ${n}`, ...(chance(0.3) ? { archived: true } : {}), ...(chance(0.8) ? { schemes: times(int(0, 3), (k) => ({ id: `s${k}`, name: `Scheme ${k}`, copayPct: pick([0, 10]) })) } : {}) }));
    add('schemeChoices', (l) => insurance.schemeChoices(l).map((x) => ({ key: x.key, insurer: x.insurer.id, scheme: x.scheme.name })), insurers);
    const sales = times(int(0, 6), () => ({ total: sum(), status: pick(['completed', 'refunded']), ...(chance(0.8) ? { insurance: { insurerId: pick(['i0', 'i1']), share: pick([0, int(1, 9000), -int(1, 900)]) } } : {}), ...(chance(0.2) ? { returnOf: 'x' } : {}) }));
    add('insurerBalance', (a, b, id) => insurance.insurerBalance(a, b, id), sales, times(int(0, 4), () => ({ kind: pick(['insurer', 'customer']), partyId: pick(['i0', 'i1']), amount: pick([500, '700', 1250.5]) })), 'i0');
  });
  times(120, () => {
    const lines = times(int(0, 4), () => (chance(0.4) ? { id: 'k', qty: int(1, 4), kit: { components: times(int(1, 3), () => ({ productId: `p${int(0, 4)}`, qty: pick([1, 2, 0.5]) })) } } : { id: `p${int(0, 4)}`, qty: pick([1, 3, 0.5, 20]) }));
    add('basketDemand', (l) => Object.fromEntries(kits.basketDemand(l)), lines);
    add('withSwaps', kits.withSwaps, times(int(0, 4), () => ({ productId: `p${int(0, 4)}`, qty: pick([1, 2, 0.5]) })), pick([{}, { p0: 'p4' }, { p1: 'p2', p2: 'p3' }]));
  });
});

// Putting back the stock of a delivery that never went in
area('putback', (add) => {
  times(80, () => {
    const p = { id: 'g1', date: '2026-12-11', branchId: pick(['main', 'kla', undefined]) }, lines = times(int(0, 4), (n) => ({ n, productId: `p${int(0, 3)}`, name: 'x', qty: pick([5, 0.5, 120]), cost: pick([0, 100, 12.5]) }));
    add('raisedSince', dstock.raisedSince, p, lines, times(int(0, 6), () => ({ productId: `p${int(0, 3)}`, qty: pick([3, -3, '4']), type: pick(['Adjustment', 'Inventory edit', 'Stock count', 'Sale']), branchId: pick(['main', 'kla', null]), date: pick(['2026-12-10T09:00:00Z', '2026-12-11T09:00:00Z', '2026-12-20T09:00:00Z']) })));
    add('missingValue', dstock.missingValue, lines);
    if (lines[0]) add('restoreId', dstock.restoreId, p, lines[0]);
  });
  for (const d of ['2026-12-11', '2026-12-30', '2026-12-31', '', '2026-12', 'x']) add('restoreTime', dstock.restoreTime, d, '2026-12-30T09:00:00.000Z', '2026-12-30');
});

// A stock count: what it changes in stock whatever synced late, what a scan counts, and what sells at each branch
area('counts', (add) => {
  const batches = ['b1', 'b2', null, undefined, ''], when = () => `2026-12-30T0${int(6, 9)}:${int(10, 59)}:00.000Z`;
  const moves = () => times(int(0, 14), () => ({ productId: pick(['p1', 'p1', 'p1', 'p2']), batchId: pick(batches), branchId: pick(['main', 'main', 'kla', undefined, '']), qty: pick([5, -2, -1.5, 30, '-4', null, 0.1]),
    type: pick(['Sale', 'Sale', 'Purchase', 'Stock count', 'Inventory edit', 'Transfer out', undefined]), date: pick([when(), when(), undefined]) }));
  times(150, () => {
    const lot = { branchId: pick(['main', 'kla', undefined]), productId: 'p1', batchId: pick(batches) }, list = moves();
    add('movedAfter', counting.movedAfter, list, lot, when());
    add('lotChange', counting.lotChange, list, moves(), lot);
  });
  times(200, () => add('countDiff', counting.countDiff, { qty: pick([0, 3, 12.5, '7', 300]), sys: pick([0, 3, 10, 298.4, '8', null]), ...(chance(0.7) ? { at: when() } : {}) },
    pick([{}, { current: pick([0, 3, 0.1 + 0.2, 298, -2]), after: pick([0, -2, 0.7, 30]) }])));
  for (const list of [[], [{ name: 'Strip', size: 10 }], [{ name: 'strip', size: 15 }, { name: 'Box', size: 100 }], [{ name: 'One', size: 1 }]]) add('scanStep', counting.scanStep, { unit: 'Tablet', packs: list });
  for (const pack of [undefined, null, { name: 'Box', size: 100, count: 5 }, { name: 'Strip', size: '10', count: 2 }, { name: 'One', size: 1, count: 4 }]) for (const q of [500, 450, 0, -100, '200', null, 25]) add('repack', counting.repack, { id: 'p1', qty: 500, pack }, q);
  times(60, () => add('soldByBranch', (l) => Object.fromEntries(branchExpiry.soldByBranch(l, 30, Date.parse('2026-12-30T09:00:00Z'))), times(int(0, 8), () => ({ status: pick(['completed', 'completed', 'refunded', undefined]),
    date: `2026-${pick(['11-29', '11-30', '12-01', '12-20'])}T09:00:00.000Z`, branchId: pick(['main', 'kla', undefined]), items: times(int(0, 3), () => (chance(0.3) ? { id: 'k', qty: 1, kit: { components: [{ id: 'p1', qty: 2 }, { id: 'p3', qty: '1.5' }] } } : { id: pick(['p1', 'p2']), qty: pick([1, 2.5, '3', null]) })) }))));
});

// Buying and branches: recalls, batches sold below zero, branch requests, moving stock before it expires, comparison, suppliers
area('buying', (add) => {
  const day = () => pick(['2026-06-01', '2026-09-15', '2026-11-20', '2026-12-10', '2026-12-29']), at = () => `${day()}T0${int(0, 9)}:15:00.000Z`, br = () => pick(['main', 'b2', '', 'main']);
  const pid = () => `p${int(1, 4)}`, code = () => pick(['B1', ' b1 ', 'B22', 'x', '']);
  const batches = () => times(int(0, 6), (n) => ({ id: `t${n}`, productId: pid(), batch: code() }));
  const alloc = () => times(int(0, 2), () => ({ batchId: pick(['t0', 't1', 't2', null]), qty: pick([1, 2, 10, -1]) }));
  const sale = (n) => ({ id: `s${n}`, number: `R-${n}`, date: at(), status: pick(['completed', 'completed', 'refunded']), branchId: br(), total: int(1, 90) * 100, tax: pick([0, 180]), ...(rnd() < 0.2 ? { returnOf: 's0' } : {}),
    customerId: pick(['walk-in', 'c1', 'c2', '']), customerName: pick(['', 'Pretend Person']), customerPhone: pick(['', '0700000000']), ...(rnd() < 0.2 ? { controlled: { patient: 'Made-up Patient', idNo: 'X1' } } : {}),
    items: times(int(0, 3), () => (rnd() < 0.2 ? { id: 'k', name: 'Kit', qty: 1, cost: 10, kit: { components: [{ id: pid(), qty: 2, alloc: alloc() }] } } : { id: pid(), name: 'M', qty: int(1, 20), cost: pick([50, 12.5]), alloc: alloc() })) });
  const strip = (r) => ({ s: r.s.id, qty: r.qty, i: r.i.id });
  times(120, () => {
    const b = batches(), prods = times(int(0, 4), (n) => ({ id: `p${n + 1}`, batch: code(), expiry: pick(['', '2027-01-31']) })), c = code(), sales = times(int(0, 7), sale), customers = [{ id: 'c1', name: 'Kaya Sample', phone: '0711111111' }, { id: 'c2', name: '', phone: '' }];
    add('recalledBatches', (x, y, z) => recall.recalledBatches({ batches: x }, y, z), b, prods, c);
    const hit = [...recall.recalledBatches({ batches: b }, prods, 'b1'), ...recall.recalledBatches({ batches: b }, prods, 'b22')];
    add('recallRows', (s, h) => recall.recallRows(s, h).map(strip), sales, hit);
    add('callList', (s, h, cu) => recall.callList(recall.recallRows(s, h), cu), sales, hit, customers);
  });
  times(160, () => {
    add('reassignTargets', (l, f) => swap.reassignTargets(l, f, '2026-12-30').map((x) => x.id), times(int(0, 5), (n) => ({ id: n === 4 ? 'lb-p1' : `t${n}`, legacy: n === 4, qty: pick([0, 3, -1, 8]), expiry: pick(['', '2026-12-30', '2026-01-31', '2028-05-31']) })), pick(['t0', 't1', null]));
    add('reassignPlan', (f, short, t) => { const r = swap.reassignPlan({ productId: 'p1', fromId: f, short, target: t }); return { error: r.error ?? null, qty: r.qty ?? 0, left: r.left ?? short }; }, pick(['t0', null]), pick([0, 2, 5.5]), pick([null, { id: 't0', qty: 4 }, { id: 't1', qty: 4 }, { id: 't1', qty: 0 }]));
  });
  const stockOf = (m) => (b, id) => m[`${b}|${id}`] || 0;
  times(120, () => {
    const st = {}; for (const b of ['main', 'b2', 'b3']) for (let n = 1; n < 5; n++) if (rnd() < 0.7) st[`${b}|p${n}`] = pick([0, 3, 12, 60, -2]);
    const prods = times(4, (n) => ({ id: `p${n + 1}`, name: `M${n + 1}`, reorder: pick([0, 5, 20]), stock: st[`main|p${n + 1}`] || 0, cost: pick([0, 100, 250]), price: 300, ...(rnd() < 0.3 ? { branchReorder: { main: pick([4, 9]), b2: 2 } } : {}), ...(rnd() < 0.1 ? { kit: { components: [] } } : {}) }));
    add('lowHere', (p, m, o) => asking.lowHere(p, stockOf(m), 'main', o), prods, st, pick(['b2', 'b3']));
    add('linesToSend', (t, m) => asking.linesToSend(t, (id) => stockOf(m)('main', id)), { items: times(int(0, 3), () => ({ productId: pid(), name: 'M', qty: pick([1, 5, 70]) })) }, st);
    const lots = Object.fromEntries(prods.map((p) => [p.id, times(int(0, 3), () => ({ qty: pick([0, 4, 25]), expiry: pick(['', '2027-01-05', '2027-01-31', '2027-03-31', '2028-01-31']) }))]));
    const sales = times(int(0, 8), sale);
    add('moveBeforeExpiry', (p, l, m, s) => branchExpiry.moveBeforeExpiry({ products: p, batchesOf: (id) => l[id], branchId: 'main', others: [{ id: 'b2' }, { id: 'b3' }], stockAt: stockOf(m), sales: s, now: Date.parse('2026-12-30T09:00:00Z') }).map(({ p: q, ...x }) => ({ id: q.id, ...x })), prods, lots, st, sales);
    const moves = times(int(0, 8), () => ({ productId: pid(), qty: pick([5, -3, -8]), type: pick(['Sale', 'Adjustment', 'Expired write-off', 'Stock count']), reason: pick(['', 'damaged']), date: at(), branchId: br(), user: 'Tia' }));
    const db = { branches: [{ id: 'main', name: 'Main' }, { id: 'b2', name: 'Two' }], products: [{ id: 'p1', cost: 100 }, { id: 'p2', cost: 250 }], batches: [], sales, movements: moves, expenses: times(int(0, 4), () => ({ date: day(), amount: pick([500, '700']), branchId: br() })) };
    add('compareBranches', (d, f, t) => compareBranches(d, (x) => String(x) >= f && String(x) < t, { from: f, to: t }), db, '2026-09-01', '2026-12-20');
    const items = () => times(int(0, 3), () => ({ productId: pid(), name: 'M', qty: pick([10, 25]), cost: pick([0, 100, 110, 95.5]) }));
    add('supplierScores', supplierScores, times(int(0, 8), (n) => ({ id: `g${n}`, supplierId: pick(['s1', 's2', '']), supplierName: pick(['Pretend Pharma', '']), date: day(), total: int(1, 9) * 1000, items: items() })),
      times(int(0, 4), (n) => ({ purchaseId: pick([`g${n}`, null]), sentAt: pick(['2026-06-01T08:00:00Z', '2026-12-01T08:00:00Z', null]), items: items() })));
    const last = Object.fromEntries(prods.filter(() => rnd() < 0.6).map((p) => [p.id, at()]));
    add('deadStock', (p, l, b, m, d) => deadstock.deadStock(p, new Map(Object.entries(l)), { batches: b, movements: m, branchId: 'main', days: d }).map((r) => ({ id: r.p.id, last: r.last, arrived: r.arrived, idle: Number.isFinite(r.idle) ? r.idle : null, value: r.value })),
      prods, last, times(int(0, 4), () => ({ productId: pid(), received: pick([day(), '']) })), times(int(0, 6), () => ({ productId: pid(), qty: pick([5, -5]), type: pick(['Purchase', 'Opening stock', 'Transfer in', 'Sale']), date: at(), branchId: br() })), pick([7, 30, 90]));
  });
  for (const o of ['', '08:00', '25:00']) for (const c of ['', '21:30', 'x']) add('withBranchHours', branchRules.withBranchHours, { closingTime: '20:00', branchHours: { main: { open: '07:00', close: '19:00' }, b2: { open: '', close: '22:00' } } }, pick(['main', 'b2', 'b3']), o, c);
  for (const v of ['12', ' 3 ', '0', '-2', '1.5', 'x', '', '99999999', '10000000']) add('validQty', orders.validQty, v);
  for (const [q, z] of [[25, 10], [30, 10], [7, 1], [7, null], [0, 10], [2.5, 2]]) add('roundToPack', orders.roundToPack, q, z);
});

// Refunds, discounts and items taken off a saved sale, under the person who did it; a phone number already in the list
area('checks', (add) => {
  const at = () => `2026-${pick(['11-20', '12-05', '12-28'])}T0${int(6, 9)}:00:00.000Z`, who = () => pick(['Tia Sample', 'Ivan Pretend', '', undefined]);
  const line = () => `${pick(['2', '1.5', '10', '-1'])}× ${pick(['Aaquil 500mg', 'Bestazol, 20mg', 'Made @ home', 'Cee × 3'])} @ ${pick(['500', '12.5'])}`, text = () => times(int(0, 3), line).join(', ');
  const side = () => ({ items: text(), total: pick([1000, 2500, '900', null]) });
  times(150, () => add('removedBy', removedBy, pick([{ before: side(), after: side() }, { before: side(), after: side() }, { before: side() }, {}, null])));
  const sale = (n) => ({ id: `s${n}`, number: pick([`R-${n}`, '']), date: at(), cashier: who(), total: pick([1000, 5400, '700', -300]), discount: pick([0, 0, 200, '50']), status: pick(['completed', 'completed', 'refunded']), branchId: pick(['main', 'b2']),
    ...(chance(0.2) ? { returnOf: 's0' } : {}), ...(chance(0.4) ? { refundedAt: at(), refundedBy: who(), refundReason: pick(['Wrong item', '']), refundApprovedBy: pick(['Tia Sample', '']) } : {}),
    items: times(int(0, 2), () => ({ name: pick(['Aaquil 500mg', 'Bestazol']) })), ...(chance(0.3) ? { edits: times(int(1, 2), () => ({ at: at(), by: who(), reason: pick(['Miscounted', '']), before: side(), after: side() })) } : {}) });
  times(150, () => add('staffChecks', (l, f, t, b) => staffChecks(l, (d) => String(d) >= f && String(d) < t, (s) => !b || s.branchId === b), times(int(0, 9), sale), pick(['2026-12-01', '2026-11-01']), '2026-12-31', pick(['', 'main'])));
  for (const v of ['0700000001', '+256 700 000001', '700000001', '12', '', null, '0700000002']) for (const id of ['a', 'z', undefined]) add('samePhone', (p, i, l) => samePhone(p, i, l) || null, v, id, [{ id: 'a', name: 'Pretend Pharma', phone: '0700 000 001' }, { id: 'b', name: 'No phone' }]);
});

// One medicine: when its batches expire, its margin, what suppliers charged, and a price for what would expire
area('insight', (add) => {
  const exp = () => pick(['', '2026-12-01', '2026-12-30', '2027-01-15', '2027-02-10', '2027-03-31', '2027-06', '2028-05-31']);
  const lots = () => times(int(0, 5), (n) => ({ id: `t${n}`, batch: pick([`B${n}`, '']), expiry: exp(), qty: pick([0, 4, 25, 60.5, -2]), cost: pick([0, 80, 120]) }));
  const med = () => ({ id: 'p1', price: pick([0, 200, 155, '250']), cost: pick([0, 100, 190, '240']) });
  times(80, () => {
    const l = lots();
    add('expiryLine', (x) => board.expiryLine(x), l);
    add('expiryByMonth', (x) => morning.expiryByMonth(x.map((b) => ({ ...b, p: { cost: 50 } })), new Date('2026-12-30T09:00:00Z')).map(({ y, m, value, batches }) => ({ y, m: m + 1, value, batches })), l);
    add('expiryOffer', (p, b, d) => board.expiryOffer(p, b, d), med(), l, pick([0, 0.5, 3]));
    add('marginOf', board.marginOf, med());
    add('priceTrend', (x) => board.priceTrend(x, 'p1'), times(int(0, 11), () => ({ date: pick(['2026-06-01', '2026-07-15', '2026-12-01', '']), supplierName: pick(['Pretend Pharma', '']), items: times(int(0, 2), () => ({ productId: pick(['p1', 'p2']), cost: pick([0, 90, 100, 115.5]) })) })));
    add('soldPerDay', (x, b) => board.soldPerDay(x, 'p1', { branchId: b, now: Date.parse('2026-12-30T09:00:00Z') }), times(int(0, 7), () => ({ date: `2026-${pick(['11-29', '12-01', '12-20'])}T10:00:00.000Z`, status: pick(['completed', 'completed', 'refunded']), branchId: pick(['main', 'b2', '']),
      items: times(int(0, 3), () => (chance(0.3) ? { id: 'k', qty: 1, kit: { components: [{ id: 'p1', qty: 2 }] } } : { id: pick(['p1', 'p2']), qty: pick([5, 1.5, -2]) })) })), pick(['main', 'b2']));
  });
});

// One person saved twice: which clients look alike, what the kept one becomes, and whose records are whose
area('custmerge', (add) => {
  const some = (v) => (chance(0.5) ? v : '');
  const client = (n) => ({ id: chance(0.05) ? 'walk-in' : `c${n}`, name: pick(['Grace Made-up', 'made-up  GRACE', 'Paul Pretend', 'P. Pretend', 'Sam Sample', '']), phone: pick(['0700 000001', '+256700000001', '0700000002', '123', '', null]),
    whatsapp: some('256700000001'), dob: some(pick(['1990-01-01', '1985-05-05'])), insuranceNo: some(pick(['P1', ' P1 ', 'P2'])), insurance: some('Sample Health'), creditLimit: pick([0, 0, 50000, undefined]), email: some('a@example.com'), address: some('Pretend Road'),
    type: some('Retail'), offers: pick(['', '', 'Agreed', 'Does not want them']), allergies: pick(['', '', 'Penicillin', ' penicillin ', 'Sulpha']), notes: some(pick(['Pays monthly', 'Likes syrup'])),
    ...(chance(0.35) ? { mergedInto: pick(['c0', 'c1', 'c2', 'c3', 'c9', '']) } : {}), ...(chance(0.05) ? { deleted: true } : {}) });
  times(150, () => {
    const list = times(int(2, 5), client), alias = custmerge.clientAliases(list), links = Object.fromEntries(alias);
    add('clientAliases', (l) => Object.fromEntries(custmerge.clientAliases(l)), list);
    add('duplicateClients', (l) => custmerge.duplicateClients(l).map((g) => ({ why: g.why, items: g.items.map((c) => c.id) })), list);
    add('mergeDoubts', custmerge.mergeDoubts, list);
    add('keptClient', (k, g) => custmerge.keptClient(k, g), list[0], list.slice(1));
    const cid = () => pick(['c0', 'c1', 'c2', 'c3', 'walk-in', null]);
    const t = pick(['sales', 'payments', 'prescriptions', 'vouchers', 'proformas', 'homeDeliveries', 'purchases']), f = t === 'payments' ? 'partyId' : 'customerId';
    const recs = times(int(1, 4), (n) => ({ id: `r${n}`, [f]: cid(), ...(t === 'payments' ? { kind: pick(['customer', 'supplier']) } : {}), total: 100 * n }));
    add('asKept', (a, l, m) => custmerge.asKept(a, l, new Map(Object.entries(m))), t, recs, links);
    add('ownClient', custmerge.ownClient, t, recs[0], { ...recs[0], [f]: cid(), status: 'refunded' }, list);
    add('foldFigures', (m, a) => custmerge.foldFigures(m, new Map(Object.entries(a))), { c0: 100, c1: 250.5, c3: -40 }, links);
  });
});

// A second look at a date or an amount that is probably a slip
area('entrychecks', (add) => {
  for (const v of ['2026-12-30', '2026-12-31', '2025-12-30', '2025-12-29', '1990-01-01', '2026-12-30T08:00:00.000Z', '', null, 'soon', '2026-1-1']) add('dateWarning', dateWarning, v, '2026-12-30');
  const shs = (n) => `UGX ${n}`;
  times(60, () => add('amountWarning', (v, others) => amountWarning(v, others, shs), pick([0, 500, 100000, 100001, '2,000,000', 1e9, 999999999, null, '']), times(int(0, 7), () => pick([0, 100, 5000, -4, null, 90000]))));
  for (const v of [0, 100, 5000, null]) for (const owed of [0, -50, 100, 4000.5, null]) add('overpaid', overpaid, v, owed);
});

// The reports: the page's own formulas are inside src/pages/Reports.tsx, which Node can't import: read from its text
const reportsPage = fs.readFileSync(new URL('../../../src/pages/Reports.tsx', import.meta.url), 'utf8');
const reportCode = (after, from, to) => {
  const start = reportsPage.indexOf(from, reportsPage.indexOf(after)) + from.length, end = reportsPage.indexOf(to, start);
  if (start < from.length || end < 0) throw new Error(`src/pages/Reports.tsx changed: ${from}`);
  return reportsPage.slice(start, end);
};
const plainJs = (code) => stripTypeScriptTypes(`function f() {${code}}`).slice('function f() {'.length, -1);
const reportSum = new Function(plainJs(reportCode('', 'const sumBy = ', '/** Share of each part').replace(/^/, 'return ')))();
const REPORT_TOOLS = { MAIN_BRANCH: 'main', dayOf: plainDay, localDate, totalByMethod: tenders.totalByMethod, sumBreakdowns: tax.sumBreakdowns, unitScaleAt: packs.unitScaleAt, dailyTotals, sumBy: reportSum, reportSummary,
  CORRECTION_TYPES: control.CORRECTION_TYPES, reasonLabel: control.reasonLabel, stockValue };
const reportRule = (names, code) => { const f = new Function(...Object.keys(REPORT_TOOLS), ...names, plainJs(code)); return (...a) => f(...Object.values(REPORT_TOOLS), ...a); };
const inPeriod = `const inBranch = (x) => branch === 'all' || (x.branchId || MAIN_BRANCH) === branch; const inRange = (x) => dayOf(x.date) >= from && dayOf(x.date) <= to && inBranch(x);`;
const reportFigures = reportRule(['db', 'products', 'from', 'to', 'branch'], inPeriod + reportCode('export default function Reports', 'productRows } = useMemo(() => {', '}, [db, products, from, to, branch]);'));
const reportProfit = reportRule(['sales', 'byId', 'by'], reportCode('function ProfitReport', 'const rows = useMemo(() => {', '}, [sales, byId, by]);'));
const reportCheck = reportRule(['products', 'target'], `return ${reportCode('function ProfitReport', 'const check = useMemo(() => ', ', [products, target]);')}`);
const reportUse = reportRule(['sales', 'byId', 'products', 'periodDays'], reportCode('function ConsumptionReport', 'idle } = useMemo(() => {', '}, [sales, byId, products, periodDays]);'));
const reportLosses = reportRule(['db', 'range', 'br', 'names', 'costOf'], `return ${reportCode('function LossReport', 'const rows = useMemo(() => ', ', [db.movements, range.from')}`);
const reportLine = reportRule(['tab', 'db', 'products', 'batchesOf', 'from', 'to', 'branch', 'fmt', 'x'], `${inPeriod} const { sales, receipts, purchases, expenses, revenue, tax, cogs, expTotal, productRows } = x;${reportCode('F9: one plain line', '{(() => {', 'return line ?')} return line;`);

// the weekly summary's rules are inside its page too
const weeklyPage = fs.readFileSync(new URL('../../../src/pages/Weekly.tsx', import.meta.url), 'utf8');
const weeklyCode = weeklyPage.slice(weeklyPage.indexOf('const iso = '), weeklyPage.indexOf('function HBars')).replaceAll('export function', 'function');
const { weeklyStats, weekStart } = new Function('MAIN_BRANCH', 'dayOf', 'soldBy', 'totalByMethod', stripTypeScriptTypes(weeklyCode) + 'return { weeklyStats, weekStart };')('main', plainDay, desk.soldBy, tenders.totalByMethod);

area('reports', (add) => {
  const sum = (l, f) => l.reduce((a, x) => a + f(x), 0), byIdOf = (l) => new Map(l.map((p) => [p.id, p]));
  times(15, (k) => {
    const db = pharmacy(), from = day(-13, -7), to = day(-6, 0), branch = pick(['all', 'all', 'main', 'kla']);
    const products = times(44, (i) => ({ id: `m${i}`, name: `Medicine m${i}`, form: pick(['Tablets', 'Syrups', '']), category: pick(['Pain', '', undefined]), cost: pick([0, int(10, 9000), int(10, 9000) / 4]), price: pick([0, int(50, 12000)]), stock: pick([0, 0, 3, 40.5, 900, -2]),
      ...(chance(0.25) ? { unitChanges: [{ at: new RealDate(NOW - int(0, 14 * 24) * 36e5).toISOString(), factor: pick([10, 0.1, 30]) }] } : {}) }));
    db.expenseCategories = [{ id: 'x1', name: 'Rent' }, { id: 'x2', name: 'Fuel' }];
    db.expenses.forEach((e) => Object.assign(e, pick([{}, { categoryId: 'x1' }, { categoryId: 'x2' }])));
    db.purchases.forEach((p) => { p.supplierName = pick(['Pretend Pharma', 'Sample Supplies']); if (chance(0.3)) p.branchId = 'kla'; });
    for (const s of db.sales) {
      for (const i of s.items) { i.cost ??= int(0, 9000) / pick([1, 3]); for (const c of i.kit?.components || []) c.cost ??= int(10, 900); if (chance(0.02)) i.id = ''; }
      if (chance(0.2)) s.desk = { by: 'Cara' };
      if (chance(0.15)) s.edits = [{ at: s.date }];
      if (chance(0.1)) s.type = 'wholesale';
    }
    db.movements = times(int(0, 30), (i) => ({ id: `x${i}`, productId: `m${int(1, 9)}`, batchId: pick([null, 'b1']), type: pick(['Sale', 'Sale', 'Adjustment', 'Inventory edit', 'Stock count', 'Expired write-off', 'Purchase']), qty: int(-20, 9), date: new RealDate(NOW - int(0, 14 * 24 * 60) * 6e4).toISOString(),
      user: pick(['Amina', 'Ben', '']), ...(chance(0.5) ? { reason: pick(['damaged', 'other', 'found']) } : {}), ...(chance(0.3) ? { note: 'Sample note' } : {}), ...pick([{}, { branchId: 'main' }, { branchId: 'kla' }]) }));
    const f = add('figures', (d, l, a, b, br) => {
      const x = reportFigures(d, l, a, b, br), pay = reportSum(x.payParts, (p) => p.m, (p) => p.v);
      return { receipts: x.receipts, sales: x.sales.length, refunds: x.refunds.length, returned: x.rets.length, refunded: sum(x.refunds, (s) => s.total) - sum(x.rets, (s) => s.total), revenue: x.revenue, tax: x.tax, cogs: x.cogs, expTotal: x.expTotal, writeOffs: x.writeOffs, pay, days: x.days.map((v) => [v.label, v.values[0]]), productRows: x.productRows, vat: x.vatRows };
    }, db, products, from, to, branch);
    const x = reportFigures(db, products, from, to, branch);
    if (!f) return;
    for (const by of ['product', 'category']) add('profitRows', (s, l, b) => reportProfit(s, byIdOf(l), b), x.sales, products, by);
    add('priceCheck', (l, t) => reportCheck(l, t).map((r) => [r.p.id, r.margin]), products, pick([20, 0, 33.3]));
    add('consumption', (s, l, a, b) => { const r = reportUse(s, byIdOf(l), l, Math.max(1, Math.round((new Date(b) - new Date(a)) / 864e5) + 1)); return { ...r, idle: r.idle.map(({ id, stock, value }) => ({ id, stock, value })) }; }, x.sales, products, from, to);
    add('staffPerformance', staffPerformance, [...x.sales, ...x.refunds]);
    const until = localDate(new Date(Date.parse(to) + 864e5)), range = [new Date(`${from}T00:00:00`).toISOString(), new Date(`${until}T00:00:00`).toISOString()], lots = [{ id: 'b1', cost: 70 }];
    add('lossReport', (d, l, b, r, br) => {
      const costOf = control.costLookup(l, b), sh = control.shrinkage(d.movements, { from: r[0], to: r[1], costOf, branchId: br });
      return { lost: sh.lost, found: sh.found, sold: sh.sold, pct: sh.pct, rows: reportLosses(d, { from: r[0], to: r[1] }, br, new Map(l.map((p) => [p.id, p.name])), costOf).sort((a, c) => a.value - c.value).map((m) => ({ id: m.id, medicine: m.medicine, value: m.value, why: m.why, note: m.note || '' })) };
    }, { movements: db.movements }, products, lots, range, branch === 'all' ? null : branch);
    const batches = products.map((p, i) => ({ id: `b-${p.id}`, productId: p.id, qty: p.stock, expiry: i % 5 ? '2028-01-31' : '2026-11-30', cost: 5 }));
    for (const tab of ['sales', 'products', 'lines', 'purchases', 'expenses', 'profit', 'income', 'stock', 'losses']) if (k % 4 === 0 || tab === 'sales' || tab === 'profit') add('reportLine', (t, d, l, bs, a, b, br) => reportLine(t, d, l, (id) => bs.filter((z) => z.productId === id), a, b, br, fmt, reportFigures(d, l, a, b, br)) || '', tab, db, products, batches, from, to, branch);
    const named = (n) => times(int(0, 3), (i) => ({ name: `${n} ${i}`, amount: pick([0, 0.004, -500, 12500, 90000.5]) }));
    add('balanceSheet', statements.balanceSheet, { banks: [{ id: 'cash-drawer', name: 'Cash at hand' }, { id: 'b-mtn', name: 'MTN' }, { id: 'b-old', name: 'Old' }], balances: { 'cash-drawer': int(-9, 90) * 1000, 'b-mtn': 0.5 }, stock: { value: int(0, 900) * 100, expired: pick([0, 1200]) },
      debtors: named('Client'), insurers: named('Insurer'), creditors: named('Supplier'), loans: named('Loan') });
    add('cashFlow', (d, a, b) => { const now = Object.values(finance.accountBalances(d)).reduce((n, v) => n + v, 0); return statements.cashFlow(finance.ledger(d), { from: a, to: b, closingNow: now }); }, { ...db, banks: [{ id: 'cash-drawer', opening: 5000 }, { id: 'b-mtn' }], customers: [], suppliers: [], insurers: [] }, from, to);
  });
  const ugx = (n) => `UGX ${Math.round(n)}`;
  times(12, () => {
    const db = pharmacy(), weeks = pick([0, -1, -1, -2]), branch = pick(['all', 'all', 'main', 'kla']);
    for (const s of db.sales) {
      for (const i of s.items) i.cost ??= int(0, 9000);
      if (chance(0.2)) s.desk = { by: 'Cara' };
      if (chance(0.05)) { s.cashier = ''; s.createdBy = pick(['Ben', undefined]); }
      s.date = new RealDate(NOW - int(0, 26 * 24) * 36e5).toISOString();
    }
    const week = (d, n, b) => weeklyStats(d, weekStart(new Date('2026-12-30T09:00:00Z'), n), b);
    add('weeklyStats', week, { sales: db.sales }, weeks, branch);
    const stock = pick([null, 1500000]), expiring = pick([0, 1, 4]), pharmacyName = pick(['Sample Pharmacy', '']);
    add('weeklyText', (d, n, b, s, e, name) => weeklyText(week(d, n, b), { fmt: ugx, pharmacy: name, stock: s, expiring: e }), { sales: db.sales.slice(0, pick([0, 1, 400])) }, weeks, branch, stock, expiring, pharmacyName);
  });
  const acts = ['Refund', 'Signed in', 'Price changed', 'Unit of issue changed', 'Selling units changed', 'Inventory edited', 'Report email added', 'User added', 'Two-step switched off', 'Settings changed', 'Day closed', 'Transfer received', 'Note', 'Purchase orders created', 'Invoices scanned', 'Draft discarded', 'Shelf assigned', 'Medicines changed'];
  for (const action of acts) for (const details of ['R102 · UGX 5,000 · wrong item · by Ben', 'R102', '']) { const a = { action, details, user: pick(['Amina', '']) }; add('auditSentence', auditText.auditSentence, a); add('auditKind', auditText.auditKind, a); }
  for (const m of [-5, -0.4, 0, 0.4, 0.5, 1, 1.5, 59.4, 59.5, 89, 90, 1439, 1440, 2159, 2160, 50000]) add('ago', (iso) => auditText.ago(iso, NOW), new RealDate(NOW - m * 60000).toISOString());
  add('ago', (iso) => auditText.ago(iso, NOW), '');
});

area('tools', (add) => {
  add('blocks', () => [notes.BLOCKS, notes.COVERS]);
  add('templates', () => notes.TEMPLATES.map((t) => [t.id, t.title, t.icon, t.blocks().map(({ id, ...b }) => (id ? b : null))]));
  for (const q of ['', ' ', 'todo', 'check', 'h2', 'WARNING', 'list', 'zzqx', 'head']) add('slashMatches', (s) => notes.slashMatches(s).map((b) => b[0]), q);
  for (const t of ['# ', '## ', '### ', '[] ', '[ ] ', '- ', '* ', '1. ', '1) ', '> ', '>> ', '! ', '!! ', '---', '2. ', '#a', '', 'Hello', '- a']) add('shortcut', (s) => notes.shortcut(s) || null, t);
  times(60, () => {
    const types = ['text', 'h1', 'todo', 'number', 'number', 'toggle', 'divider', undefined];
    const blocks = Array.from({ length: int(0, 7) }, (_, i) => ({ id: chance(0.1) ? undefined : `b${i}`, type: pick(types), text: pick(['', 'Fridge log', 'Count', 7, undefined]), checked: chance(0.4), children: pick([undefined, 'Inside']) }));
    add('readable', notes.readable, { id: 'n1', title: 'A', blocks: pick([blocks, blocks, blocks, undefined, []]), body: pick([undefined, 'Loose words']), text: pick([undefined, 'More']) });
    const full = blocks.map((b, i) => ({ ...b, id: `b${i}`, type: b.type || 'text', text: String(b.text ?? '') }));
    add('progress', notes.progress, { blocks: full });
    add('pageText', notes.pageText, { title: 'Page', blocks: full });
    if (full.length) add('numberOf', notes.numberOf, full, int(0, full.length - 1));
    const pages = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, title: ['SOPs', 'cold chain', 'Agenda', '', 'Zebra', 'banking'][i], parentId: i && chance(0.7) ? `p${int(0, i - 1)}` : null }));
    add('childrenOf', (l, p) => notes.childrenOf(l, p).map((n) => n.id), pages, pick([null, 'p0', 'p1']));
    add('branchIds', notes.branchIds, pages, `p${int(0, 5)}`);
    add('pathTo', (l, id) => notes.pathTo(l, id).map((n) => n.id), pages, `p${int(0, 5)}`);
  });
  const list = help.FAQ;
  add('faqIds', () => list.map((f) => [f[0], f[1]]));
  for (const q of ['', 'printer', 'refund', 'mobile money', 'print receipt', 'password', 'stock count', 'x', 'zzqx', 'Sale  hold']) add('searchFaq', (s, l) => help.searchFaq(s, l).map((f) => f[0]), q, list);
  add('supportMessage', help.supportMessage, { pharmacy: 'Sample Pharmacy', user: 'Tia', version: '2.0' });
  add('supportMessage', help.supportMessage, { pharmacy: '', user: '', version: '', extra: 'My address is: ' });
  for (const p of ['', '0772 123 456', '+256 772-123-456', '256772123456', 'abc']) add('intlPhone', help.intlPhone, p);
  for (const v of ['=1+1', '+256 772', '-5', '@name', '\ttab', 'plain', 'say "hi"', '', null, -500, 2.5, 0, true]) add('toCSV', toCSV, [{ a: v, b: 'x' }, { b: v, a: 1 }]);
});

area('themes', (add) => {
  const keys = ['bg', 'surface', 'surface-2', 'border', 'border-strong', 'text', 'primary', 'primary-2', 'sidebar', 'sidebar-2', 'sidebar-text', 'ok', 'warn', 'danger', 'info', 'violet', 'pill', 'pill-on', 'logo-2', 'side-top', 'side-bottom', 'hero-a', 'hero-b', 'hero-on', 'chart-line',
    ...[1, 2, 3, 4].flatMap((n) => ['a', 'b', 'on', 'sub', 'icon', 'glyph'].map((k) => `kpi-${n}-${k}`)), ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => `hue-${n}`)];
  const paint = (id) => { const t = themes.themeById(id), v = themes.themeVars(t); return [t.id, t.name, t.group, t.base === 'dark', Object.fromEntries(keys.map((k) => [k, String(v[`--${k}`] ?? '').toLowerCase().replace(/, ([\d.]+)\)$/, (_, a) => `, ${Math.round(a * 255)})`)]))]; };
  add('ids', () => [themes.THEMES.map((t) => [t.id, !!t.extra]), themes.THEME_TWINS.map((t) => t.id)]);
  const all = [...themes.THEMES, ...themes.THEME_TWINS].map((t) => t.id);
  for (const id of all) { add('paint', paint, id); for (const b of ['light', 'dark']) add('twinFor', themes.twinFor, id, b); }
  for (const id of [...Object.keys(themes.RETIRED), ...Object.keys(themes.RETIRED).map((x) => `${x}-dark`), 'pro-dark', 'none', '']) add('currentThemeId', themes.currentThemeId, id);
  for (const c of ['#7a1fa2', '#f59e0b', '#0d9488', '#111111', '#ffe600', 'red']) add('brand', (hex) => { themes.setBrandColor(hex); return [paint('brand'), paint('brand-dark')]; }, c);
  themes.setBrandColor('');
  const old = Object.keys(themes.RETIRED);
  times(40, () => add('allowedThemes', (b) => themes.allowedThemes(b).filter((t) => !t.twinOf).map((t) => t.id), pick([null, { themes: [] }, { themes: Array.from({ length: int(1, 5) }, () => pick([...all, ...old])), themesV: pick([undefined, 1, 2, 2]) }])));
  times(40, () => add('paletteFor', (base, ids, want) => themes.paletteFor(base, ids.map(themes.themeById), want), pick(['light', 'dark']), Array.from({ length: int(1, 5) }, () => pick(all)), pick(['', ...all, ...old])));
  for (const f of ['Tablet', 'tabs', 'Caplet', 'Capsules', 'Syrup', 'Eye drops', 'Suspension', 'Oral solution', 'Injection', 'Vial', 'IV infusion', 'Cream', 'Ointment', 'Inhaler', 'Nasal spray', 'Sachet', 'Powder for suspension', 'Pessary', 'Suppository', 'Device', '', 'GEL', 'Drop']) add('formColour', prolook.formColour, f);
  for (const n of ['Tia Sample', 'tia sample', '', 'A', 'Zoë Ängström', '李雷', 'Sam 🙂 Lee', '  spaced  name ', 'Mary-Jane O’Connor']) add('staffHue', prolook.staffHue, n);
  for (const h of [0, 6, 11, 12, 16, 17, 23]) add('daypart', (iso) => prolook.daypart(new RealDate(iso)), new RealDate(Date.UTC(2026, 11, 30, h, 30)).toISOString());
  times(80, () => {
    const clock = () => pick(['19:00', '07:00', '00:00', '12:30', '23:59', '']), at = new RealDate(Date.UTC(2026, int(0, 11), int(1, 28), int(0, 23), int(0, 59))).toISOString();
    add('inHours', (iso, a, b) => prolook.inHours(new RealDate(iso), a, b), at, clock(), clock());
    const p = { schedule: { on: chance(0.5), morning: pick(['', 'pro']), afternoon: pick(['', 'mint-teal']), evening: pick(['', 'navy-teal']) }, darkHours: { on: false, from: '19:00', to: '07:00' }, themeOfDay: chance(0.6) };
    add('scheduledTheme', (q, iso, l) => prolook.scheduledTheme(q, new RealDate(iso), l), p, at, pick([[], ['pro'], ['pro', 'mint-teal', 'brand']]));
    add('lookForUser', prolook.lookForUser, { role: pick(['Admin', 'cashier', undefined]), look: pick([undefined, null, { theme: 'pro' }, {}]) }, pick([{}, { lookByRole: { admin: 'brand', cashier: 'navy-teal' } }]));
  });
});

// the calendar, the storage page and the idle screen keep their rules inside their pages: read from their text
const pageText = (file) => fs.readFileSync(new URL(`../../../src/${file}`, import.meta.url), 'utf8');
const between = (text, a, b) => { const i = text.indexOf(a), j = text.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`today's app changed: ${a}`); return text.slice(i, j); };
const calPage = pageText('pages/Calendar.tsx'), engagePage = pageText('engage.tsx'), storagePage = pageText('pages/Storage.tsx');
const cal = new Function(`${stripTypeScriptTypes(between(calPage, 'const iso = ', 'export default'))}; return { occurs, googleLink, icsFile, addDays };`)();
const calAuto = new Function('today', 'addDays', 'db', 'products', 'batchesOf', plainJs(between(calPage, 'const out = [];\n    const names', '}, [db.prescriptions')));
const calDay = new Function('occurs', 'db', 'auto', 'd', plainJs(`return ${between(calPage, 'onDay = (d: any) => ', 'const first = ').slice('onDay = (d: any) => '.length)}`));
const calCells = new Function('addDays', 'month', plainJs(`${between(calPage, 'const first = ', 'const shift = ')} return cells;`));
const inRange = new Function('limits', 'r', plainJs(`${between(storagePage, 'const inRange = ', 'const logs = ')} return inRange(r);`));
const nowDay = () => new Date(NOW).toISOString().slice(0, 10), apart = (d) => Math.round((Date.parse(d.slice(0, 10)) - Date.parse(nowDay())) / 864e5);
const insightsOf = new Function('today', 'dayOf', 'daysSince', 'daysUntil', 'isFeaturable', 'db', 'products', plainJs(between(engagePage, 'const warn = db.settings.expiryWarnDays', '}, [db.sales')));
const mixed = new Function('ins', plainJs(between(engagePage, 'const lists = [ins.shortExpiry', '}, [ins]);')));
const slidesOf = new Function('HEALTH_TIPS', 'candidates', 'ai', plainJs(between(engagePage, 'const byId = new Map<any, any>(candidates', '}, [candidates, ai]);')));

area('everyday', (add) => {
  const evDay = () => day(-60, 60);
  const event = (i) => { const time = pick(['', undefined, '09:30', '14:00', '23:15']); return { id: `e${i}`, title: pick(['Staff meeting', 'NDA, inspection', 'Rent; due', 'Back\\slash', 'Two\nlines', 'Été & 100%']), date: evDay(), time, endTime: time ? pick(['', undefined, '10:30', '08:00', '23:59']) : '',
    repeat: pick(['none', undefined, 'daily', 'weekly', 'monthly', 'yearly', 'odd']), ...(chance(0.2) ? { until: evDay() } : {}), ...(chance(0.5) ? { notes: pick(['Bring; licences', '', 'a\nb, c']) } : {}) }; };
  times(200, (i) => { const e = event(i); add('occurs', cal.occurs, e, pick([e.date, evDay(), cal.addDays(e.date, 7), cal.addDays(e.date, 30), cal.addDays(e.date, 365)])); });
  for (const d of ['2024-02-29', '2026-01-31', '2026-12-31']) for (const r of ['monthly', 'yearly', 'weekly']) for (const n of [28, 31, 59, 365, 366, 1461]) add('occurs', cal.occurs, { date: d, repeat: r }, cal.addDays(d, n));
  times(60, (i) => add('googleLink', cal.googleLink, event(i)));
  times(30, () => add('icsFile', cal.icsFile, times(int(0, 6), event), pick(['Sample Pharmacy · RxPOS', 'A, B; C'])));
  for (const m of ['2026-01', '2026-02', '2026-06', '2026-11', '2026-12', '2027-02', '2027-08', '2028-02']) add('monthCells', (x) => calCells(cal.addDays, x), m);
  times(40, () => {
    const customers = [{ id: 'c1', name: 'Amina Test' }, { id: 'c2', name: '' }];
    const prescriptions = times(int(0, 6), (i) => ({ id: `r${i}`, status: pick(['Dispensed', 'Dispensed', 'Pending']), date: evDay(), ...(chance(0.7) ? { dispensedOn: evDay() } : {}), refillDays: pick([30, '7', 0, '', undefined, 90]), customerId: pick(['c1', 'c2', 'c9']), medications: 'Sample 1x3' }));
    const products = times(4, (i) => ({ id: `p${i}`, name: `Medicine ${i}`, stock: pick([0, 5, 12.5]) }));
    const batches = Object.fromEntries(products.map((p) => [p.id, times(int(0, 3), (k) => ({ id: `${p.id}b${k}`, qty: pick([0, 3, 12.5, 40]), batch: `B${k}`, expiry: pick(['', day(-5, 5), day(380, 420)]) }))]));
    const events = times(int(0, 5), event), db = { customers, prescriptions, events }, auto = calAuto(nowDay, cal.addDays, db, products, (id) => batches[id]);
    add('autoEvents', (d, p, b) => calAuto(nowDay, cal.addDays, d, p, (id) => b[id]).map((e) => [e.id, e.kind, e.date, e.title]), db, products, batches);
    add('onDay', (e, a, d) => calDay(cal.occurs, { events: e }, a, d).map((x) => [x.id, x.kind]), events, auto, pick([nowDay(), ...auto.map((a) => a.date), ...events.map((e) => e.date)]));
  });

  for (const c of [0, 1, 2, 3, 45, 48, 51, 57, 61, 67, 71, 77, 80, 82, 85, 86, 95, 99]) add('weatherName', (x) => weather.describe(x)[0], c);
  times(80, () => {
    const set = { roomMax: pick([undefined, '', 0, 25, '27.5', 'x']), roomMin: pick([undefined, 15, '10']), fridgeMin: pick([undefined, 2, '3']), fridgeMax: pick([undefined, 8, 0]), humidityMax: pick([undefined, 65, '70']), hotAlert: pick([undefined, 30, 28]) };
    add('storageLimits', weather.storageLimits, set);
    add('storageAdvice', (cur, s) => weather.storageAdvice(cur, weather.storageLimits(s)), pick([null, { temperature_2m: int(180, 360) / 10, relative_humidity_2m: int(30, 99) }, { temperature_2m: 30.5, relative_humidity_2m: 65 }]), set);
    add('inRange', (r, s) => inRange(weather.storageLimits(s), r), { place: pick(['Fridge', 'Room', 'Store', 'Outside']), temp: int(-20, 350) / 10, humidity: pick([null, int(30, 90)]) }, set);
  });
  times(20, () => {
    const time = times(72, (h) => `2026-12-${29 + Math.floor(h / 24)}T${String(h % 24).padStart(2, '0')}:00`);
    add('sixHourReadings', weather.sixHourReadings, pick([null, {}, { current: { time: `2026-12-30T${String(int(0, 23)).padStart(2, '0')}:15` }, hourly: { time, temperature_2m: time.map(() => pick([null, int(-30, 340) / 10])), relative_humidity_2m: time.map(() => pick([null, int(20, 99)])) } }]));
  });

  for (let d = 0; d < 40; d++) add('tipFor', (x, n) => tipFor(x, n), `2026-${String(1 + (d % 12)).padStart(2, '0')}-${String(1 + (d % 28)).padStart(2, '0')}`, pick([8, 14]));
  times(60, () => {
    const products = times(int(0, 24), (i) => ({ id: `m${i}`, name: `Medicine ${i}`, price: pick([0, int(5, 90) * 100]), cost: pick([0, int(5, 90) * 50 + i]), stock: pick([0, 4, 12.5, 60 + i]), rx: chance(0.2), controlled: chance(0.1), expiry: pick(['', day(-10, 200)]) }));
    const sales = times(int(0, 8), (i) => ({ id: `s${i}`, date: `${day(-120, 0)}T08:00:00.000Z`, status: pick(['paid', 'paid', 'refunded']), items: times(int(1, 3), () => ({ id: `m${int(0, 23)}`, qty: 1 })) }));
    const settings = { expiryWarnDays: pick([undefined, 30, 0]), deadDays: pick([undefined, 45, 120]) }, db = { sales, settings };
    const find = (p, d) => insightsOf(nowDay, plainDay, (x) => -apart(x), apart, isFeaturable, d, p);
    add('insights', (p, d) => Object.values(find(p, d)).map((l) => l.map((x) => [x.kind, x.p.id, x.note, x.staff])), products, db);
    const cards = times(int(0, 4), () => ({ id: `m${int(0, 30)}`, headline: 'Pick', line: 'Line' })).filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i), tips = times(int(0, 3), () => ({ text: 'Rest well', topic: 'sleep' }));
    add('slides', (p, d, c, t) => slidesOf(HEALTH_TIPS, mixed(find(p, d)), { order: c.map((x) => x.id), cards: new Map(c.map((x) => [x.id, x])), tips: t }).map((x) => (x.kind === 'tip' ? ['tip', x.text, x.source, !!x.ai] : [x.kind, x.p.id, x.ai?.headline || '', false])), products, db, cards, tips);
  });
});

// ---- the search over the whole app (src/components/AiOmnibar.tsx) and the facts its AI is given ----
const omniPage = pageText('components/AiOmnibar.tsx');
const omniNames = new Function(`${plainJs(between(omniPage, 'const OLD_NAMES', '\n'))}; return OLD_NAMES;`)(), omniSuggested = new Function(`${plainJs(between(omniPage, 'const SUGGESTED', '\n'))}; return SUGGESTED;`)();
const omniFind = new Function('q', 'commands', 'pages', 'products', 'db', 'recentSearches', 'searchProducts', 'online', 'linked', 'can', 'fmt', 'OLD_NAMES', 'SUGGESTED',
  `const Icon = 0, History = 0, Pill = 0, User = 0, ReceiptText = 0, WifiOff = 0, ShoppingCart = 0, LineChart = 0, Stethoscope = 0, navigate = () => {}, setQ = navigate, setActive = navigate, run = navigate; ${plainJs(between(omniPage, "const slash = q.startsWith('/')", '// run is recreated'))}`);

area('find', (add) => {
  const names = ['Paracetamol 500mg', 'Amoxicillin 250mg', 'Panadol Extra', 'Cetirizine 10mg', 'Coartem 20/120', 'Ibuprofen 400mg', 'Salbutamol inhaler', 'Vitamin C 100mg', 'Amoxil syrup', 'Paracetamol syrup'];
  const products = names.map((name, i) => ({ id: `p${i}`, name, generic: pick(['', 'paracetamol', 'amoxicillin']), form: 'Tablets', price: 100 * (i + 1), cost: 60 * (i + 1), stock: [0, 3, 40, 12.5][i % 4], reorder: [5, 5, 0, 20][i % 4] }));
  const customers = ['Amina Test', 'Okello Sample', 'Paul Pretend', 'Paula Example', 'Pat Made'].map((name, i) => ({ id: `c${i}`, name, phone: `07700000${i}1` }));
  const sales = times(12, (i) => ({ id: `s${i}`, number: `INV-${100 + i}`, total: 500 * i, date: `${day(-120, 0)}T08:00:00.000Z`, status: pick(['paid', 'paid', 'refunded']), items: times(2, () => ({ id: `p${int(0, 9)}`, qty: 1 })) }));
  const commands = [['New sale', 'sell till pos'], ['Receive stock', 'add stock delivery invoice purchase'], ['Add a customer', 'new client patient'], ['Add an expense', 'new expense spend'], ['New note page', 'note sop page'], ['Pin this page', 'pin favourite menu']].map(([label, words]) => ({ label, words }));
  const pages = [['/', 'Dashboard'], ['/pos', 'Retail Sale'], ['/inventory', 'Stock levels'], ['/appearance', 'Appearance'], ['/customers', 'Customers'], ['/sales', 'Sales History'], ['/add-stock', 'Add Stock'], ['/reports', 'Reports'], ['/notes', 'Notes & SOPs']].map(([to, label]) => ({ to, label }));
  const rights = ['pos.sell', 'sales.view', 'reports', 'inventory.view', 'customers'];
  const run = (q, o) => omniFind(q, commands, pages, products, { customers, sales }, () => o.recent, searchProducts, o.online, o.linked, (r) => o.can.includes(r), (n) => `${Number(n)}`, omniNames, omniSuggested).map((x) => [x.section, x.label, x.dot || '', !!x.disabled]);
  for (const q of ['', '/', '/new', '/pin', '/stock', '/zzz', 'p', 'pa', 'para', 'parcetamol', '?para', ' ? amox 250', 'amoxilin', 'colours', 'stock', 'INV-10', 'inv-111', 'okello', '0770', 'new', 'zzzz', 'Pau', 'panadol', '?', 'vit c'])
    for (const o of [{ online: true, linked: true, can: rights, recent: ['para', 'inv'] }, { online: false, linked: true, can: ['pos.sell', 'customers'], recent: [] }, { online: true, linked: false, can: [...rights], recent: ['x'] }, { online: true, linked: true, can: ['customers'], recent: [] }])
      add('find', (t, w) => run(t, w), q, o, { products, customers, sales, commands, pages });
  times(30, () => {
    const list = products.map((p) => ({ ...p, stock: pick([0, 3, 40, 12.5]), reorder: pick([0, 5, 20]) })), batches = Object.fromEntries(list.map((p) => [p.id, times(int(0, 3), (k) => ({ batch: `B${k}`, qty: pick([0, 3, 12.5, 40]), expiry: pick(['', day(-20, 20), day(170, 190), day(400, 500)]), cost: int(1, 40) * 5 + 0.5 }))]));
    const sold = sales.map((x) => ({ ...x, date: `${day(-120, 0)}T08:00:00.000Z` }));
    add('ownerFacts', (p, b, x) => ownerFacts({ db: { sales: x }, products: p, batchesOf: (id) => b[id] }), list, batches, sold);
  });
});

area('aiplan', (add) => {
  const part = () => pick([-0.4, 0, 0.05, 0.1, 0.333, 0.5, 0.905, 1, 1.4, int(0, 1000) / 1000]);
  times(150, () => { const b = { x: part(), y: part(), w: part(), h: part() }; add('clampBox', aiClient.clampBox, b); add('boxPixels', aiClient.boxPixels, b, int(1, 4000), int(1, 4000)); });
  for (const s of [undefined, 0, 400, 401, 403, 404, 408, 409, 413, 429, 500, 502, 503, 504, 507]) { add('cantAnswer', (x) => aiClient.cantAnswer({ status: x ?? undefined }), s ?? null); add('laterMayWork', (x) => aiClient.laterMayWork({ status: x ?? undefined }), s ?? null); }
  for (const kind of ['invoice', 'prescription']) times(12, () => add('merged', aiClient.merged, kind, times(int(0, 3), (i) => pick([{}, { lines: [{ name: `m${i}` }] }, { prescriber: pick(['', 'Dr Sample', 'Dr Pretend']), patient: 'x', items: [{ name: `r${i}`, qty: 2 }] }]))));
  times(40, () => add('infoKey', infoKey, pick(['info', 'interactions']), times(int(0, 5), () => pick(['Amoxicillin', ' amoxicillin ', 'Paracetamol  500mg', 'WARFARIN', '', 'aspirin']))));
  times(160, () => {
    const plan = pick([null, {}, { paidUntil: 'soon' }, { name: pick(['', 'Standard', 'Free trial']), price: pick([0, 150000, 1250000]), currency: 'UGX', paidUntil: day(-60, 60) }]), on = day(-10, 10);
    add('planState', planState, plan, on);
    if (plan) add('planLine', planLine, plan, on);
  });
});

// buttons by what they do: today's own tagger, given every button's words as they stand in src/ (--check: it writes nothing)
process.argv.push('--check');
const { tagFile } = await import('../../../scripts/tag-buttons.mjs');
area('meaning', (add) => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'), info = fs.readFileSync(path.join(root, 'src/components/NavMenus.tsx'), 'utf8');
  for (const [, to, say] of info.slice(info.indexOf('PAGE_INFO:'), info.indexOf('\n};')).matchAll(/'(\/[^']*)': '((?:[^'\\]|\\.)*)'/g)) { add('pageColour', pageColour, to); add('pageInfo', () => say.replaceAll("\\'", "'"), to); }
  for (const v of ['UGX -400', '-3', '−3', 'UGX 0', '0', '0%', '0.00', '10', 'UGX 1,000', '(200)', 'None', 'UGX 0.5', '-', '12 of 0']) for (const w of [false, true]) add('figureLevel', (x, warn) => figureLevel(x, warn ? 'red' : 'teal') ?? null, v, w);
  const words = new Set(fs.globSync('src/**/*.tsx', { cwd: root }).flatMap((f) => tagFile(fs.readFileSync(path.join(root, f), 'utf8').replace(/ data-act="\w+"/g, ''), f)).map((b) => b.label.replace(/\s+/g, ' ').trim()).filter((w) => w && !/[<>{}"`]/.test(w)));
  const act = (label, main) => tagFile(`const x = <button className="btn${main ? ' primary' : ''}">{${JSON.stringify(label)}}</button>;`, 'x.tsx')[0].act;
  for (const w of [...words].sort()) add('act', act, w, w.length % 2 === 0);
});

fs.mkdirSync(out, { recursive: true });
let total = 0;
for (const [name, cases] of Object.entries(areas)) {
  fs.writeFileSync(path.join(out, `${name}.json`), `[\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);
  total += cases.length;
  console.log(`${name}: ${cases.length}`);
}
console.log(`${total} cases`);
