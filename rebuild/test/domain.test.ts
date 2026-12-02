// The rebuild's own invariants (brief §4 and §12): exact money, refunds mirror sales, shares add up, movement rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toMinor, toMicro, toMajorText, divRound, lineTotal, cartSubtotal, allocate, add, neg, times, MoneyError, type Minor,
} from '../src/domain/money.ts';
import { checkMovement, mayRecord, stockByBatch, sellable, type Movement } from '../src/domain/stock.ts';
import { BUILT_IN_ROLES, can } from '../src/domain/permissions.ts';

test('divRound rounds half away from zero', () => {
  assert.equal(divRound(5n, 2n), 3n);
  assert.equal(divRound(-5n, 2n), -3n);
  assert.equal(divRound(4n, 3n), 1n);
  assert.equal(divRound(-4n, 3n), -1n);
  assert.throws(() => divRound(1n, 0n), MoneyError);
});

test('parsing is exact and refuses junk', () => {
  assert.equal(toMinor('0.1', 2) + toMinor('0.2', 2), toMinor('0.3', 2));
  assert.equal(toMinor(0.1 + 0.2, 2), 30);
  assert.equal(toMajorText(toMinor('12.5', 2), 2), '12.50');
  assert.equal(toMajorText(toMinor('-0.05', 2), 2), '-0.05');
  assert.equal(toMicro('7.8333333'), 7_833_333);
  for (const bad of ['', '1,250', 'abc', '1e5', 'NaN']) assert.throws(() => toMinor(bad, 0), MoneyError, bad);
  assert.throws(() => toMinor(Number.NaN, 0), MoneyError);
  assert.throws(() => toMinor('1', 9), MoneyError);
  assert.throws(() => toMinor('99999999999999999999', 0), MoneyError);
});

test('a refund rounds to exactly minus the sale', () => {
  for (let p = 1; p < 3000; p += 13) {
    for (const q of ['0.5', '1.25', '3', '7.833333']) {
      const sale = times(p as Minor, toMicro(q));
      const refund = times(p as Minor, toMicro('-' + q));
      assert.equal(refund, neg(sale), `${p} × ${q}`);
    }
  }
});

test('a line is never negative and the cart is the sum of rounded lines', () => {
  assert.equal(lineTotal({ price: 100 as Minor, qty: toMicro(1), discount: 500 as Minor }), 0);
  const lines = [
    { price: 667 as Minor, qty: toMicro('1.5') },
    { price: 1000 as Minor, qty: toMicro(2), discount: 150 as Minor },
  ];
  assert.equal(cartSubtotal(lines), add(lineTotal(lines[0]!), lineTotal(lines[1]!)));
  assert.equal(cartSubtotal(lines), 1001 + 1850);
});

test('a discount split across lines adds up exactly, whatever the weights', () => {
  for (let amount = -1000; amount <= 1000; amount += 37) {
    for (const w of [[1, 1, 1], [3, 0, 7], [5], [0, 0], [100000, 1, 1, 1]]) {
      const parts = allocate(amount as Minor, w);
      const total = w.reduce((a, b) => a + b, 0);
      assert.equal(parts.reduce((a, b) => a + b, 0), total ? amount : 0, `${amount} over ${w}`);
      w.forEach((x, i) => { if (x === 0) assert.equal(parts[i], 0); });
    }
  }
  assert.deepEqual(allocate(10 as Minor, [1, 1, 1]), [4, 3, 3]);
});

test('movement rules: sign, reason, type', () => {
  assert.equal(checkMovement({ type: 'Sale', qty: toMicro(-1) }), null);
  assert.equal(checkMovement({ type: 'Sale', qty: toMicro(1) }), 'wrong-sign');
  assert.equal(checkMovement({ type: 'Refund', qty: toMicro(-1) }), 'wrong-sign');
  assert.equal(checkMovement({ type: 'Adjustment', qty: toMicro(-2) }), 'reason-missing');
  assert.equal(checkMovement({ type: 'Adjustment', qty: toMicro(-2), reason: 'Broken bottle' }), null);
  assert.equal(checkMovement({ type: 'Sale', qty: 0 as never }), 'zero-qty');
  assert.equal(checkMovement({ type: 'Magic' as never, qty: toMicro(1) }), 'unknown-type');
});

test('who may record what, by built-in role', () => {
  const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
  assert.equal(mayRecord('Sale', (p) => can(role('cashier'), p)), true);
  assert.equal(mayRecord('Refund', (p) => can(role('cashier'), p)), false);
  assert.equal(mayRecord('Adjustment', (p) => can(role('pharmacist'), p)), false);
  assert.equal(mayRecord('Adjustment', (p) => can(role('manager'), p)), true);
  assert.equal(mayRecord('Stock count', (p) => can(role('dispenser'), p)), false); // counts, cannot post
  assert.equal(can(undefined, 'pos.sell'), false);
});

test('stock is the sum of movements per batch and branch; two offline sales of the last unit both count', () => {
  const m = (id: string, qty: number, branchId = 'main', batchId: string | null = 'b1'): Movement => ({
    id, type: qty < 0 ? 'Sale' : 'Purchase', productId: 'p1', batchId, branchId, qty: toMicro(qty), at: '2026-12-02T10:00:00Z', by: 'u1',
  });
  const ledger = [m('1', 1), m('2', -1), m('3', -1), m('4', 5, 'east'), m('5', 2, 'main', null)];
  const s = stockByBatch(ledger, 'p1', 'main');
  assert.equal(s.get('b1'), toMicro(-1)); // oversold: kept, flagged elsewhere, never dropped
  assert.equal(s.get(''), toMicro(2));
  assert.equal(stockByBatch(ledger, 'p1', 'east').get('b1'), toMicro(5));
});

test('a batch expiring today is still sellable; yesterday is not', () => {
  assert.equal(sellable({ expiry: '2026-12-02' }, '2026-12-02'), true);
  assert.equal(sellable({ expiry: '2026-12-01' }, '2026-12-02'), false);
  assert.equal(sellable({ expiry: '' }, '2026-12-02'), true);
});
