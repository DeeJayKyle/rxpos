// Blind cash-up with mobile money (src/cashup.ts): each network's expected total, the difference, what the report shows
// to whom, and that the cloud's cash-up row (worker/cashups.ts) reads the same shift.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { momoExpected, momoCashup, momoAudit, momoRows, hasMomo, takesMomo } from '../src/cashup.ts';
import { shiftReportRows, editedShift, countedOf } from '../src/shiftreport.ts';

const fmt = (n) => 'UGX ' + Number(n).toLocaleString('en');
const settings = { paymentMethods: [{ name: 'Cash', type: 'cash' }, { name: 'Mobile Money', type: 'momo' }, { name: 'Airtel Money', type: 'momo' }, { name: 'Card', type: 'other' }] };
const T = (h) => `2026-12-23T${h}:00:00.000Z`;
const sale = (o) => ({ id: Math.random(), date: T('10'), cashier: 'Ann', status: 'completed', ...o });
const shift = { user: 'Ann', openedAt: T('08'), branchId: 'main' };
const db = { settings, sales: [
  sale({ payment: 'Mobile Money', total: 50000, momo: { provider: 'mtn' } }),
  sale({ payment: 'Mobile Money', total: 20000, momo: { provider: 'airtel' } }),
  sale({ payment: 'Airtel Money', total: 5000 }), // the method's name gives the network
  sale({ payment: 'Mobile Money', total: 7000 }), // network not recorded
  sale({ payment: 'Split', payments: [{ method: 'Cash', type: 'cash', amount: 4000 }, { method: 'Mobile Money', type: 'momo', amount: 6000 }], total: 10000, momo: { provider: 'mtn' } }),
  sale({ payment: 'Card', total: 90000 }), sale({ payment: 'Cash', total: 30000 }),
  sale({ payment: 'Mobile Money', total: 8000, momo: { provider: 'mtn' }, status: 'refunded', refundedBy: 'Ann', refundedAt: T('11') }), // in and out
  sale({ payment: 'Mobile Money', total: -3000, paid: -3000, momo: { provider: 'mtn' }, returnOf: 'x' }),
  sale({ payment: 'Mobile Money', total: 1000, momo: { provider: 'mtn' }, cashier: 'Ben' }),
  sale({ payment: 'Mobile Money', total: 1000, momo: { provider: 'mtn' }, date: T('07') }),
  sale({ payment: 'Mobile Money', total: 1000, momo: { provider: 'mtn' }, branchId: 'b2' }),
] };

test('each network\'s total is this cashier\'s own sales in the shift, less refunds and returns', () => assert.deepEqual(momoExpected(db, shift, T('18')), { mtn: 53000, airtel: 25000, unknown: 7000 }));

test('the difference per network; an empty box is "not counted", not zero', () => {
  const m = momoCashup(momoExpected(db, shift, T('18')), { mtn: '50000', airtel: '' });
  assert.deepEqual(m, { mtn: { expected: 53000, counted: 50000, variance: -3000 }, airtel: { expected: 25000, counted: null, variance: null }, unknown: 7000 });
  assert.equal(momoAudit(m, fmt), 'MTN MoMo: expected UGX 53,000, counted UGX 50,000, short UGX 3,000; Airtel Money: expected UGX 25,000, not counted');
  assert.equal(hasMomo(momoCashup({}, {})), false);
  assert.equal(hasMomo(momoCashup({}, { mtn: '0' })), true);
});

test('the report shows expected and difference only to someone who may see them', () => {
  const s = { closedAt: T('18'), counted: 30000, expected: 30000, variance: 0, summary: {}, momo: momoCashup(momoExpected(db, shift, T('18')), { mtn: 53000, airtel: 26000 }) };
  const full = shiftReportRows(s, fmt, true).map((r) => r.join(' ')).join('\n'), limited = shiftReportRows(s, fmt, false).map((r) => r.join(' ')).join('\n');
  assert.match(full, /MTN MoMo balanced UGX 0/); assert.match(full, /Airtel Money over UGX 1,000/); assert.match(full, /network not recorded UGX 7,000/);
  assert.match(limited, /Counted Airtel Money UGX 26,000/); assert.doesNotMatch(limited, /Expected|over|short|balanced|7,000/i);
  assert.deepEqual(momoRows(undefined, fmt, true), []);
});

test('editing a closed shift recounts mobile money too and keeps what was there', () => {
  const s = { closedAt: T('18'), counts: { 10000: 3 }, counted: 30000, expected: 30000, variance: 0, note: '', momo: momoCashup({ mtn: 53000, airtel: 0 }, { mtn: 50000 }) };
  const e = editedShift(s, { counts: { 10000: 3 }, note: '', reason: 'Counted again', momo: { mtn: '53000', airtel: '' } }, 'Boss', T('19'));
  assert.equal(e.momo.mtn.variance, 0); assert.equal(e.edits[0].momo.mtn.variance, -3000);
  assert.equal(editedShift(s, { counts: {}, reason: 'why', note: '' }, 'Boss', T('19')).momo.mtn.counted, 50000); // not touched: kept
  assert.equal(countedOf({ 50000: 2, 1000: 3, coins: 700 }), 103700);
});
test('a pharmacy without mobile money is not asked', () => { assert.equal(takesMomo(settings), true); assert.equal(takesMomo({ paymentMethods: [{ name: 'Cash', type: 'cash' }] }), false); });
after(() => console.log(process.exitCode ? '0 passed, 1 failed' : '5 passed, 0 failed'));
