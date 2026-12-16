// What Add Stock shows before a delivery is received (src/deliverychecks.ts): the summary and the things worth a
// second look. The same cases are in rxpos_flutter/test/features/delivery_checks_test.dart. Fictional data.
import assert from 'node:assert/strict';
import { deliveryReview, invoiceKey, sameInvoice, mostReceived, packSizeInName, guessPackSize, packCostSlips, farFrom } from '../src/deliverychecks.ts';
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('PASS ', name); };
const show = { money: (n) => 'UGX ' + Math.round(n).toLocaleString('en-US'), date: (d) => d };
const products = new Map([['pcm', { cost: 50, price: 100 }], ['amx', { cost: 300, price: 500 }]]);
const purchases = [
  { id: 'g1', number: 'GRN-7', supplierId: 's1', invoice: 'INV-0042', date: '2026-11-10', items: [{ productId: 'pcm', qty: 100 }, { productId: 'amx', qty: 30 }] },
  { id: 'g2', number: 'GRN-8', supplierId: 's2', invoice: '0042', date: '2026-11-12', items: [{ productId: 'pcm', qty: 200 }] },
];
const base = { products, purchases, supplierId: 's1', supplierName: 'Lakeview Medical', invoice: '5667', date: '2026-11-22', today: '2026-11-22', scanned: false,
  lines: [{ productId: 'pcm', name: 'Paracetamol 500mg', qty: 100, cost: 52, price: 100, expiry: '2028-06-30' }], total: 5200, invoiceTotal: '' };

ok('invoice numbers compared without case, spaces or punctuation', () => {
  assert.equal(invoiceKey(' inv 0042 '), invoiceKey('INV-0042'));
  assert.equal(sameInvoice(purchases, 's1', 'inv0042').id, 'g1');
  assert.equal(sameInvoice(purchases, 's1', '0042'), null, 'another supplier\'s 0042');
  assert.equal(sameInvoice(purchases, 's1', ''), null);
  assert.equal(mostReceived(purchases, 'pcm'), 200);
});
ok('a delivery with nothing unusual: the summary only', () => {
  const r = deliveryReview(base, show);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.summary, ['Lakeview Medical · invoice 5667 · dated 2026-11-22', '1 line, 100 units, total UGX 5,200']);
});
ok('a supplier\'s price rise (5% or more, under a slip): by how much, and the margin it leaves', () => {
  const r = deliveryReview({ ...base, lines: [{ ...base.lines[0], cost: 55 }], total: 5500 }, show);
  assert.deepEqual(r.warnings, ['Paracetamol 500mg: the cost went up 10%, UGX 50 → UGX 55 a unit. At UGX 100 the margin is 45% (was 50%). Raise the retail price?']);
});
ok('each warning', () => {
  const r = deliveryReview({ ...base, date: '2026-11-12', dateRead: true, invoice: 'inv 0042', invoiceTotal: '6000', lines: [
    { productId: 'pcm', name: 'Paracetamol 500mg', qty: 1000, cost: 500, price: 400, expiry: '2027-02-01' },
    { productId: 'amx', name: 'Amoxicillin 500mg', qty: 10, cost: 100, price: 500, expiry: '2028-01-01' },
    { productId: null, name: 'Newmed Syrup', qty: 5, cost: 1000, price: 1500, expiry: '2028-01-01' },
  ], total: 5500 }, show);
  assert.deepEqual(r.warnings, [
    'Dated 2026-11-12, 10 days ago (the date read from the invoice): Purchase history and reports will list it on that day, not today.',
    'Invoice inv 0042 from Lakeview Medical was already received on 2026-11-10 (GRN-7). Receiving it again adds the stock twice.',
    'The invoice total is UGX 6,000 but the lines add up to UGX 5,500, UGX 500 short: a line may be missing or a figure mistyped.',
    'Paracetamol 500mg: cost UGX 500 a unit, last time UGX 50 (10.0 times more). Is it the price of a whole pack, or the quantity in packs?',
    'Paracetamol 500mg: 1000 units, 5 times the most received before (200). Is the quantity right?',
    'Paracetamol 500mg: expires on 2027-02-01, in 71 days: short-dated.',
    'Paracetamol 500mg: the retail price UGX 400 is below the cost UGX 500.',
    'Amoxicillin 500mg: cost UGX 100 a unit, last time UGX 300 (3.0 times less). Is it the price of a whole pack, or the quantity in packs?',
  ]);
  assert.deepEqual(r.summary.slice(2), ['1 new medicine · 1 retail price changed']);
});
ok('limits: just inside them is not asked about', () => {
  const r = deliveryReview({ ...base, total: 5500, date: '2026-11-19', invoiceTotal: '5500.4', lines: [
    { productId: 'pcm', name: 'P', qty: 999, cost: 99, price: 100, expiry: '2027-05-21' }, // cost 1.98×, qty < 5×200, 180 days
    { productId: 'amx', name: 'A', qty: 19, cost: 151, price: 500, expiry: '' }, // 19 units: too few to ask about
  ] }, show);
  // 1.98× is not taken for a pack's price; it is said as a price rise (16 Dec 2026), and nothing else is asked
  assert.deepEqual(r.warnings, ['P: the cost went up 98%, UGX 50 → UGX 99 a unit. At UGX 100 the margin is 1% (was 50%). Raise the retail price?']);
});
// A pack's price on a line received in single units (the shape of a real delivery on 3 Dec 2026; fictional names)
ok('units in a pack read from a name', () => {
  assert.equal(packSizeInName('Losartan-H Tabs 30s'), 30);
  assert.equal(packSizeInName("Paracetamol 100's"), 100);
  assert.equal(packSizeInName('Furosemide 40mg tabs 10x10'), 100);
  assert.equal(packSizeInName('Aspirin-75 tabs'), 0);
  assert.equal(packSizeInName('Amoxicillin 500mg'), 0);
  assert.equal(packSizeInName('Syrup 5x5ml'), 0, 'a dose, not a pack');
});
ok('the pack a price fits: the name first, then common sizes; none when the price is plausibly one unit', () => {
  assert.equal(guessPackSize({ cost: 11500, lastCost: 400, names: ['Losartan-H Tabs 30s'] }), 30);
  assert.equal(guessPackSize({ cost: 42000, lastCost: 1300, names: ['Amlodipine-H'] }), 30);
  assert.equal(guessPackSize({ cost: 5000, lastCost: 240, names: ['Fever tabs'] }), 20);
  assert.equal(guessPackSize({ cost: 10000, lastCost: 100, sizes: [5, 10], names: ['Aspirin-75'] }), 100, 'its strip of 10 is still 10 times off: a box of 100');
  assert.equal(guessPackSize({ cost: 1000, lastCost: 100, sizes: [5, 10] }), 10, 'its own strip');
  assert.equal(guessPackSize({ cost: 150, lastCost: 100 }), 0, 'a price rise, not a pack');
  assert.equal(guessPackSize({ cost: 13000, lastCost: 12500 }), 0);
  assert.equal(guessPackSize({ cost: 5000, lastCost: 0 }), 0, 'no last cost: nothing to compare');
  assert.equal(farFrom(1000, 100), true); assert.equal(farFrom(150, 100), false);
});
ok('a unit cost above the retail price and far from the last cost is refused until received by the pack or repriced', () => {
  const meds = new Map([['los', { name: 'Losartan-H Tabs 30s', unit: 'Tablet', cost: 400, price: 600 }], ['asp', { name: 'Aspirin-75', unit: 'Unit', cost: 100, price: 200, packs: [{ name: 'Strip', size: 10 }] }], ['syr', { name: 'Cough Syrup', unit: 'Bottle', cost: 3500, price: 5000 }]]);
  const slips = packCostSlips([
    { productId: 'los', name: 'Losartan-H Tabs 30s', cost: 11500, price: 600 }, // 5 boxes typed as 5 tablets
    { productId: 'asp', name: 'Aspirin-75', cost: 1000, price: 200 }, // a box of 100 taken as a strip of 10
    { productId: 'syr', name: 'Cough Syrup', cost: 3800, price: 5000 }, // a real price rise
    { productId: 'los', name: 'Losartan-H Tabs 30s', cost: 383.33, price: 600 }, // received as 5 boxes of 30: fine
    { productId: null, name: 'New one', cost: 9000, price: 100 }, // a new medicine: no last cost to compare
  ], meds);
  assert.deepEqual(slips.map((x) => [x.name, x.size, x.unit]), [['Losartan-H Tabs 30s', 30, 'tablet'], ['Aspirin-75', 10, 'unit']]);
  assert.deepEqual(packCostSlips([{ productId: 'los', cost: 11500, price: 12000 }], meds), [], 'the retail price raised above the cost: a real rise is allowed');
});
console.log(`\n${passed} passed, 0 failed`);
