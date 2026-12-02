// Differential tests: the rebuild's typed rules against the existing app's own modules (read-only imports from
// ../../src). Same inputs must give the same results; where the old float arithmetic differs, the case is listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore -- the existing app is plain JavaScript
import * as old from '../../src/money.js';
// @ts-ignore
import { allocate as oldAllocate, expiryLevel as oldExpiryLevel } from '../../src/fefo.js';
// @ts-ignore
import { ALL_PERMISSIONS, DEFAULT_ROLES } from '../../src/access.js';
// @ts-ignore
import { MOVEMENT_RULES } from '../../worker/policy.js';
import { toMinor, toMicro, lineTotal, taxOf, rateBp, unitPrice, toMajorText, type Minor } from '../src/domain/money.ts';
import { allocateFefo, expiryLevel, MOVEMENT_PERMISSIONS, type BatchStock } from '../src/domain/stock.ts';
import { PERMISSIONS, BUILT_IN_ROLES } from '../src/domain/permissions.ts';

// deterministic pseudo-random numbers (mulberry32), so a failure is reproducible
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const major = (m: Minor, d: number) => Number(toMajorText(m, d));

test('permission keys and built-in roles match src/access.js', () => {
  assert.deepEqual([...PERMISSIONS], ALL_PERMISSIONS);
  for (const r of DEFAULT_ROLES as { id: string; name: string; permissions: string[] }[]) {
    const mine = BUILT_IN_ROLES.find((x) => x.id === r.id);
    assert.ok(mine, `role ${r.id} missing`);
    assert.equal(mine.name, r.name);
    assert.deepEqual([...mine.permissions].sort(), [...r.permissions].sort(), `role ${r.id}`);
  }
  assert.equal(BUILT_IN_ROLES.length, DEFAULT_ROLES.length);
});

test('movement permissions match worker/policy.js MOVEMENT_RULES', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(MOVEMENT_PERMISSIONS).map(([k, v]) => [k, [...v]])),
    MOVEMENT_RULES,
  );
});

test('line totals equal src/money.js on 20,000 UGX cases, except where the old float arithmetic mis-rounds a tie', () => {
  const r = rng(1);
  const floatTies: string[] = [];
  for (let i = 0; i < 20000; i++) {
    const price = Math.floor(r() * 500000);
    const qty = Math.round(r() * 5000) / 100; // up to 2 decimals, like a split pack
    const discount = Math.floor(r() * 2000);
    const want = old.lineTotal({ price, qty, discount }, 0);
    const got = major(lineTotal({ price: toMinor(price, 0), qty: toMicro(qty), discount: toMinor(discount, 0) }), 0);
    if (got === want) continue;
    // Only allowed difference: the exact amount ends in exactly .5 (cents of qty × price), the rebuild rounds it away
    // from zero as the documented rule says, and the old code's binary float landed just below the tie.
    const exactHundredths = BigInt(price) * BigInt(Math.round(qty * 100)) - BigInt(discount) * 100n;
    assert.equal(exactHundredths % 100n, 50n, `price ${price} qty ${qty} discount ${discount}: not a tie`);
    assert.equal(got - want, 1, `price ${price} qty ${qty} discount ${discount}`);
    floatTies.push(`${price} × ${qty} − ${discount}`);
  }
  // recorded for the parity report (docs/05-test-results.md)
  assert.ok(floatTies.length < 200, `${floatTies.length} differences`);
  console.log(`# old float rounding differed on ${floatTies.length} of 20,000 lines, all exact .5 ties; e.g. ${floatTies.slice(0, 3).join('; ')}`);
});

test('tax (inclusive and exclusive) equals src/money.js on 20,000 cases', () => {
  const r = rng(2);
  for (let i = 0; i < 20000; i++) {
    const net = Math.floor(r() * 10_000_000);
    const rate = [18, 16, 12.5, 5, 0][Math.floor(r() * 5)] ?? 18;
    for (const inclusive of [false, true]) {
      const want = old.taxOf(net, rate, { inclusive, decimals: 0 });
      const got = taxOf(toMinor(net, 0), rateBp(rate), inclusive);
      assert.equal(major(got, 0), want, `net ${net} rate ${rate} inclusive ${inclusive}`);
    }
  }
});

test('split-pack unit prices equal src/money.js', () => {
  for (let pack = 0; pack <= 20000; pack += 7) {
    for (const per of [1, 2, 3, 6, 7, 10, 12, 28, 30, 100]) {
      assert.equal(major(unitPrice(toMinor(pack, 0), per), 0), old.unitPrice(pack, per, 0), `${pack}/${per}`);
    }
  }
});

test('2-decimal currencies: the rebuild is exact where the old float rounding can drift', () => {
  // 1.005 × 1 at 2 decimals: exact decimal arithmetic gives 1.01 (half away from zero)
  assert.equal(toMajorText(lineTotal({ price: toMinor('1.005', 3) as Minor, qty: toMicro(1) }), 3), '1.005');
  assert.equal(toMajorText(toMinor('1.005', 2), 2), '1.01');
  assert.equal(toMajorText(toMinor('-1.005', 2), 2), '-1.01');
  // agreement on ordinary 2-decimal prices
  const r = rng(3);
  let differ = 0;
  for (let i = 0; i < 5000; i++) {
    const price = Math.floor(r() * 1_000_000) / 100;
    const qty = Math.floor(r() * 50) + 1;
    const want = old.lineTotal({ price, qty }, 2);
    const got = major(lineTotal({ price: toMinor(price, 2), qty: toMicro(qty) }), 2);
    if (got !== want) differ++;
  }
  assert.equal(differ, 0, 'whole quantities at 2 decimals agree');
});

test('FEFO allocation equals src/fefo.js on 5,000 random shelves', () => {
  const r = rng(4);
  // the old module reads the device clock; give the rebuild the same "today"
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dayOffset = (n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  for (let i = 0; i < 5000; i++) {
    const n = Math.floor(r() * 5);
    const batches = Array.from({ length: n }, (_, k) => ({
      id: `b${k}`,
      batch: `B${k}`,
      expiry: r() < 0.1 ? '' : dayOffset(Math.floor(r() * 800) - 200),
      qty: Math.floor(r() * 20) - 2,
    })).sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
    const qty = Math.floor(r() * 40) + 1;
    const allowExpired = r() < 0.2;
    const want = oldAllocate(batches, qty, { allowExpired });
    const mine: BatchStock[] = batches.map((b) => ({ ...b, qty: toMicro(b.qty) }));
    const got = allocateFefo(mine, toMicro(qty), today, allowExpired).map((a) => ({ ...a, qty: a.qty / 1e6 }));
    assert.deepEqual(got, want, JSON.stringify({ batches, qty, allowExpired }));
  }
});

test('expiry traffic light equals src/fefo.js', () => {
  const today = '2026-12-02';
  for (let n = -400; n <= 400; n += 1) {
    const x = new Date(Date.UTC(2026, 11, 2 + n)).toISOString().slice(0, 10);
    assert.equal(expiryLevel(x, today), oldExpiryLevel(x, today), x);
  }
  assert.equal(expiryLevel('', today), oldExpiryLevel('', today));
});
