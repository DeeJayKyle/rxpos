// Loyalty points and vouchers (29 Nov 2026, src/loyalty.ts): earning, spending, the balance from sales (also on a
// device keeping recent history), refunds, voucher codes and states, the cloud's write rule and its sale checks.
//   node tests/unit-loyalty.mjs
import { loyaltyOf, pointsFor, maxRedeem, applyRewards, pointsEntries, voucherCode, normCode, voucherState, checkVoucher, isUseOnly, rewardFindings, rewardLines, pointsLine, rewardOf } from '../src/loyalty.ts';
import { sumEntries, broughtForward } from '../src/balances.ts';
import { decide, moneyView } from '../worker/policy.js';
import { saleFindings } from '../worker/anomalies.js';
import { DEFAULT_ROLES } from '../src/access.ts';
import { planReturn } from '../src/returns.ts';
import { saleTax } from '../src/tax.ts';
import { saleLines as efrisLines } from '../src/efris.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x) : ''}`); };

// ---- rules ----
const cfg = loyaltyOf({});
check('on by default: 1 point per 1,000, worth 10, from 100 points', cfg.on && cfg.spend === 1000 && cfg.worth === 10 && cfg.minRedeem === 100, JSON.stringify(cfg));
check('the owner turns it off', loyaltyOf({ loyalty: { on: false } }).on === false);
check('nonsense rates fall back to the defaults', loyaltyOf({ loyalty: { spend: -5, worth: 'x' } }).spend === 1000 && loyaltyOf({ loyalty: { worth: 0 } }).worth === 10);
check('25,999 paid earns 25 points', pointsFor(25999, cfg, 'c1') === 25);
check('the walk-in client earns nothing', pointsFor(50000, cfg, 'walk-in') === 0 && pointsFor(50000, cfg, '') === 0);
check('nothing with loyalty off', pointsFor(50000, loyaltyOf({ loyalty: { on: false } }), 'c1') === 0);
check('fewer than the minimum points: none can be spent', maxRedeem(99, 100000, cfg) === 0);
check('spend no more than they have', maxRedeem(340, 100000, cfg) === 340);
check('…and no more than the sale is worth', maxRedeem(5000, 2500, cfg) === 250);
const a = applyRewards({ amount: 10000, points: 300, voucher: { value: 5000 }, cfg });
check('a voucher then points come off the sale', a.voucherValue === 5000 && a.points === 300 && a.pointsValue === 3000 && a.total === 8000, JSON.stringify(a));
const b = applyRewards({ amount: 4000, points: 300, voucher: { value: 5000 }, cfg });
check('never more than the sale: a bigger voucher covers it, no points used', b.voucherValue === 4000 && b.points === 0 && b.total === 4000, JSON.stringify(b));

// ---- the balance from sales ----
const s = (id, x) => ({ id, number: 'R' + id, date: '2026-11-0' + id + 'T10:00:00Z', customerId: 'c1', total: 1000, paid: 1000, items: [], status: 'completed', ...x });
const sales = [s(1, { pointsEarned: 120 }), s(2, { pointsEarned: 40, rewards: { points: 100, pointsValue: 1000 } }), s(3, { pointsEarned: 50, status: 'refunded', refundedAt: '2026-11-08T09:00:00Z', rewards: { points: 20, pointsValue: 200 } }), s(4, { customerId: 'walk-in', pointsEarned: 99 })];
const db = { sales };
const pts = sumEntries(db).points;
check('balance = earned − spent; a refund reverses its sale; walk-in has none', pts.get('c1') === 120 + 40 - 100 && !pts.has('walk-in'), JSON.stringify([...pts]));
check('a refund is dated the refund day', pointsEntries(sales[2]).map((e) => e.date.slice(0, 10)).join() === '2026-11-03,2026-11-08');
const W = '2026-11-03';
const bf = broughtForward(db, W).points.get('c1') || 0, recent = sumEntries(db, (e) => String(e.date) >= W).points.get('c1') || 0;
check('a device keeping recent history: brought forward + recent = the whole', bf + recent === pts.get('c1') && bf === 60, `${bf} + ${recent}`);
check('a return of part of a sale makes no points entries', pointsEntries(s(5, { returnOf: 's1', pointsEarned: 10 })).length === 0);

// ---- vouchers ----
const code = voucherCode();
check('a code is V- and 6 easy-to-read characters', /^V-[A-HJ-NP-Z2-9]{6}$/.test(code), code);
check('codes are typed any way: "v 7kq2mx", "V7KQ2MX", "7kq2mx"', normCode('v 7kq2mx') === 'V-7KQ2MX' && normCode('V7KQ2MX') === 'V-7KQ2MX' && normCode('7kq2mx') === 'V-7KQ2MX');
const v = { id: 'v1', code: 'V-7KQ2MX', value: 5000, expiry: '2026-12-31' };
check('active until its expiry, then expired', voucherState(v, '2026-12-31') === 'active' && voucherState(v, '2027-01-01') === 'expired');
check('used, cancelled', voucherState({ ...v, usedAt: 'x', usedSaleId: 's' }, '2026-12-01') === 'used' && voucherState({ ...v, cancelled: true }, '2026-12-01') === 'cancelled');
check('found by code at the till', checkVoucher([v], 'v-7kq2mx', '2026-12-01').ok);
check('an unknown, used or expired code is refused, saying why', !checkVoucher([v], 'V-AAAAAA', '2026-12-01').ok && /already used \(R9\)/.test(checkVoucher([{ ...v, usedAt: 'x', usedSaleId: 's', usedNumber: 'R9' }], v.code, '2026-12-01').error) && /expired/.test(checkVoucher([v], v.code, '2027-02-01').error));
const used = { ...v, usedAt: '2026-12-01T10:00:00Z', usedSaleId: 's9', usedNumber: 'R9', usedBy: 'Cash' };
check('the till marking it used is "use only"', isUseOnly(v, used));
check('…but not when the value changes too', !isUseOnly(v, { ...used, value: 50000 }));

// ---- the cloud's write rule ----
const permsOf = (id) => new Set(DEFAULT_ROLES.find((r) => r.id === id).permissions);
const as = (role) => { const p = permsOf(role); return async (ch, old = null) => (await decide(ch, old, role, (perm) => role === 'admin' || p.has(perm))).ok; };
const cashier = as('cashier'), manager = as('manager');
const V = (rec, deleted) => ({ t: 'vouchers', id: 'v1', rec, deleted });
check('a cashier cannot issue a voucher', !(await cashier(V(v))));
check('a manager can (Loyalty vouchers)', await manager(V(v)));
check('a cashier can mark a voucher used by a sale', await cashier(V(used), v));
check('a cashier cannot raise its value', !(await cashier(V({ ...v, value: 99999 }), v)));
check('a cashier cannot make a used voucher unused', !(await cashier(V(v), used)));
check('a cashier cannot delete one', !(await cashier(V(null, true), v)));
check('a cashier may re-send the same used voucher', await cashier(V({ ...used, updatedAt: 'later' }), used));

// ---- the cloud's sale checks ----
const sale = { id: 's9', number: 'R9', date: '2026-12-01T10:00:00Z', type: 'retail', status: 'completed', customerId: 'c1', items: [{ id: 'p1', name: 'Amox', qty: 10, price: 1000 }], subtotal: 10000, discount: 0, tax: 0,
  rewards: { points: 300, pointsValue: 3000, voucherId: 'v1', voucherCode: v.code, voucherValue: 5000 }, total: 2000, paid: 2000, pointsEarned: 2 };
const products = new Map([['p1', { name: 'Amox', price: 1000 }]]);
const kinds = async (x, ctx = { rewards: { voucher: used, cfg } }) => (await saleFindings(x, products, () => false, ctx)).map((f) => f.kind).sort().join(',');
check('a sale with points and a voucher adds up: no findings', (await kinds(sale)) === '', await kinds(sale));
check('rewards that do not add up are a totals finding', (await kinds({ ...sale, total: 1000, paid: 1000 })) === 'totals');
check('a voucher the pharmacy never issued is flagged', (await kinds(sale, { rewards: { voucher: null, cfg } })) === 'reward');
check('a voucher used by another sale is flagged', (await kinds(sale, { rewards: { voucher: { ...used, usedSaleId: 'other' }, cfg } })) === 'reward');
check('points above the pharmacy\'s rate are flagged', rewardFindings({ ...sale, rewards: { points: 10, pointsValue: 3000 } }, { cfg }).length === 1);
check('points on a walk-in sale are flagged', rewardFindings({ ...sale, customerId: 'walk-in', rewards: { points: 300, pointsValue: 3000 } }, { cfg }).length === 1);
check('the rewards are part of the sale\'s money view', moneyView(sale) !== moneyView({ ...sale, rewards: { ...sale.rewards, voucherValue: 9000 } }));
const plain = { ...sale }; delete plain.rewards; delete plain.pointsEarned;
check('…and a sale without them keeps its old view (no "rewards" in it)', !moneyView(plain).includes('rewards'));
check('rewardOf adds both', rewardOf(sale) === 8000);

// ---- a return of part of a sale with rewards ----
const half = planReturn({ ...sale, paid: 2000 }, [], [{ line: 0, qty: 5 }]);
check('returning half gives back half of what was paid (rewards are not paid back in cash)', half.ok && half.total === 1000 && half.back === 1000, JSON.stringify(half && { t: half.total, b: half.back }));

// ---- VAT and EFRIS with rewards: they come off before VAT, like the discount ----
const vt = saleTax([{ price: 1000, qty: 10, taxCategory: 'standard' }], { discount: 8000, standardRate: 18 });
check('VAT on what is left after the rewards (2,000 at 18% = 360)', vt.tax === 360, vt.tax);
const ef = efrisLines({ ...sale, tax: 360, total: 2360, items: [{ ...sale.items[0], taxCategory: 'standard', tax: 360 }] }, { standardRate: 18 });
const efNet = ef.lines ? ef.lines.reduce((a, l) => a + l.net, 0) : (Array.isArray(ef) ? ef.reduce((a, l) => a + l.net, 0) : NaN);
check('the EFRIS invoice lines are net of the rewards', Math.abs(efNet - 2000) < 1, JSON.stringify(ef).slice(0, 200));

// ---- receipts ----
check('receipt lines for points and the voucher', JSON.stringify(rewardLines(sale)) === JSON.stringify([['Loyalty points (300)', 3000], ['Voucher V-7KQ2MX', 5000]]));
check('the points line', pointsLine({ pointsEarned: 12, pointsBalance: 1340 }) === 'Points earned: 12 · Points balance: 1,340' && pointsLine({}) === '');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
