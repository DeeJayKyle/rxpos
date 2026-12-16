// Sale checks on the cloud (workplan step 3, worker/anomalies.ts): what is flagged for the owner, and what is not.
//   node unit-anomalies.mjs
import { saleFindings, fingerprint, stockFindings } from '../worker/anomalies.ts';
import { moneyView } from '../worker/policy.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x !== '' ? '  ' + String(x) : ''}`); };

const products = new Map([
  ['p1', { name: 'Amox', price: 1000, wholesale: 800, updatedAt: '2026-01-01T00:00:00Z' }],
  ['p2', { name: 'Para', price: 500, packs: [{ name: 'Box', size: 3, price: 1300 }], updatedAt: '2026-01-01T00:00:00Z' }],
  ['p3', { name: 'Later', price: 900, updatedAt: '2026-12-01T00:00:00Z' }], // price changed after the sale
]);
const base = { id: 's1', number: 'R1', date: '2026-11-09T10:00:00Z', type: 'retail', status: 'completed', items: [{ id: 'p1', name: 'Amox', qty: 2, price: 1000 }], subtotal: 2000, discount: 0, tax: 0, total: 2000, paid: 2000 };
const sale = (x = {}) => ({ ...base, ...x });
const cashier = () => false; // no discount, no price edit
const boss = () => true;
const kinds = async (s, can = cashier) => (await saleFindings(s, products, can)).map((f) => f.kind).sort().join(',');

check('a correct sale has no findings', (await kinds(sale())) === '');
check('lines that do not add up to the subtotal', (await kinds(sale({ subtotal: 1500, total: 1500, paid: 1500 }))) === 'totals');
check('a total that is not subtotal − discount + tax', (await kinds(sale({ total: 1000, paid: 1000 }))) === 'totals');
check('rounding of a split pack is not a finding', (await kinds(sale({ items: [{ id: 'p2', qty: 3, price: 433.3333, pack: { name: 'Box', size: 3 } }], subtotal: 1300, total: 1300, paid: 1300 }), boss)) === '');
check('tax that adds up is fine', (await kinds(sale({ tax: 360, total: 2360, paid: 2360 }))) === '');
check('paid more than the total', (await kinds(sale({ paid: 5000 }))) === 'paid');
check('a negative quantity is invalid', (await kinds(sale({ items: [{ id: 'p1', qty: -2, price: 1000 }], subtotal: 0, total: 0, paid: 0 }), boss)).includes('invalid'));
check('a discount by a role without "Give discounts"', (await kinds(sale({ discount: 200, total: 1800, paid: 1800 }))) === 'discount');
check('…not when the role may give discounts', (await kinds(sale({ discount: 200, total: 1800, paid: 1800 }), (p) => p === 'pos.discount')) === '');
// 2026-11 audit: a sale of a quotation is trusted only when it really is that quotation
const pf1 = { id: 'pf1', number: 'PF-1', status: 'Open', items: [{ id: 'p1', qty: 2, price: 1000 }], discount: 200 };
const withPf = async (s, pf, can = cashier) => (await saleFindings(s, products, can, { proforma: pf })).map((f) => f.kind).sort().join(',');
check('…not when it came from a proforma (the cloud has it, same lines and discount)', (await withPf(sale({ discount: 200, total: 1800, paid: 1800, proformaId: 'pf1' }), pf1)) === '');
check('a made-up proformaId no longer switches the checks off', (await withPf(sale({ discount: 200, total: 1800, paid: 1800, proformaId: 'nope' }), null)) === 'discount,proforma');
check('…nor does a proforma with a smaller discount', (await withPf(sale({ discount: 900, total: 1100, paid: 1100, proformaId: 'pf1' }), pf1)) === 'discount,proforma');
check('…nor one whose lines were changed', (await withPf(sale({ items: [{ id: 'p1', qty: 2, price: 100 }], subtotal: 200, discount: 0, total: 200, paid: 200, proformaId: 'pf1' }), { ...pf1, discount: 0 })) === 'price,proforma');
check('…nor one already sold as another receipt', (await withPf(sale({ discount: 200, total: 1800, paid: 1800, proformaId: 'pf1' }), { ...pf1, status: 'Converted', saleNumber: 'R-OTHER' })) === 'discount,proforma');
check('the same receipt sent again keeps trusting its own conversion', (await withPf(sale({ discount: 200, total: 1800, paid: 1800, proformaId: 'pf1' }), { ...pf1, status: 'Converted', saleNumber: 'R1' })) === '');
check('a line below the medicine\'s price by a role without "Change prices"', (await kinds(sale({ items: [{ id: 'p1', qty: 2, price: 600 }], subtotal: 1200, total: 1200, paid: 1200 }))) === 'price');
const priceF = (await saleFindings(sale({ items: [{ id: 'p1', name: 'Amox', qty: 2, price: 600 }], subtotal: 1200, total: 1200, paid: 1200 }), products, cashier))[0];
check('…says what it was sold at and what is lost', priceF?.amount === 800 && /600 instead of 1,000/.test(priceF?.detail), priceF?.detail);
check('…not when the role may change prices', (await kinds(sale({ items: [{ id: 'p1', qty: 2, price: 600 }], subtotal: 1200, total: 1200, paid: 1200 }), (p) => p === 'pos.price_edit')) === '');
check('the wholesale price counts on a wholesale sale', (await kinds(sale({ type: 'wholesale', items: [{ id: 'p1', qty: 2, price: 800 }], subtotal: 1600, total: 1600, paid: 1600 }))) === '');
check('a pack line is compared with the pack\'s own price', (await kinds(sale({ items: [{ id: 'p2', qty: 3, price: 1300 / 3, pack: { name: 'Box', size: 3 } }], subtotal: 1300, total: 1300, paid: 1300 }))) === '');
check('a medicine re-priced after the sale is not compared', (await kinds(sale({ items: [{ id: 'p3', qty: 1, price: 100 }], subtotal: 100, total: 100, paid: 100 }))) === '');
check('an unknown medicine is not compared', (await kinds(sale({ items: [{ id: 'nope', qty: 1, price: 1 }], subtotal: 1, total: 1, paid: 1 }))) === '');
check('a refunded sale is not re-checked', (await kinds(sale({ status: 'refunded', total: 1 }))) === '');
check('the same money gives the same fingerprint (a re-send keeps "checked")', fingerprint(moneyView(sale())) === fingerprint(moneyView({ ...sale(), receiptSent: true })));
check('different money gives a new fingerprint', fingerprint(moneyView(sale())) !== fingerprint(moneyView(sale({ total: 1 }))));

// step 8: credit limits (src/credit.ts, and the cloud's finding)
const { overLimit } = await import('../src/credit.ts');
check('within the limit: nothing', overLimit({ limit: 1000, owed: 500, total: 400, tendered: 0 }) === null);
check('over it: limit, owed and what this sale adds', JSON.stringify(overLimit({ limit: 1000, owed: 800, total: 500, tendered: 100 })) === JSON.stringify({ limit: 1000, owed: 800, adds: 400 }));
check('paid in full now: nothing goes on credit', overLimit({ limit: 1000, owed: 5000, total: 500, tendered: 500 }) === null);
check('no limit: never over', overLimit({ limit: 0, owed: 1e9, total: 1, tendered: 0 }) === null && overLimit({ owed: 1, total: 1 }) === null);
const onCredit = sale({ customerId: 'c1', customerName: 'Grace', paid: 0 });
const cr = await saleFindings(onCredit, products, cashier, { credit: { limit: 1000, owed: 800 } });
check('a cashier\'s credit sale over the limit is flagged, saying no reason was given', cr.length === 1 && cr[0].kind === 'credit' && /No reason given/.test(cr[0].detail) && cr[0].amount === 1800, JSON.stringify(cr));
const cr2 = await saleFindings({ ...onCredit, creditOver: { reason: 'regular client, pays Friday' } }, products, cashier, { credit: { limit: 1000, owed: 800 } });
check('…quoting the reason when one was given', /pays Friday/.test(cr2[0]?.detail || ''));
check('a Finance role is not flagged', (await saleFindings(onCredit, products, (p) => p === 'finance', { credit: { limit: 1000, owed: 800 } })).length === 0);
check('within the limit is not flagged', (await saleFindings(onCredit, products, cashier, { credit: { limit: 5000, owed: 800 } })).length === 0);

// step 20: the role's discount ceiling
const disc15 = sale({ discount: 300, total: 1700, paid: 1700 });
const lim = async (s, max, can = (p) => p === 'pos.discount') => (await saleFindings(s, products, can, { maxDiscount: max })).map((f) => f.kind).join(',');
check('a discount above the role\'s limit is flagged', (await lim(disc15, 10)) === 'discount-limit');
const dl = (await saleFindings(disc15, products, (p) => p === 'pos.discount', { maxDiscount: 10 }))[0];
check('…saying by how much (15% against 10%, 100 too much)', /15% of the sale\) is above this role's limit of 10%/.test(dl?.detail) && dl?.amount === 100, dl?.detail);
check('at or under the limit is fine', (await lim(disc15, 15)) === '' && (await lim(sale({ discount: 100, total: 1900, paid: 1900 }), 10)) === '');
check('no limit set: never flagged', (await lim(disc15, null)) === '');
check('a proforma\'s discount is not the cashier\'s', ((await saleFindings({ ...disc15, proformaId: 'pf1' }, products, (p) => p === 'pos.discount', { maxDiscount: 10, proforma: { ...pf1, discount: 300 } })).map((f) => f.kind).join(',')) === '');
// 2026-11 audit: prices lowered at the till count towards the role's discount ceiling
const cut = sale({ items: [{ id: 'p1', name: 'Amox', qty: 2, price: 800 }], subtotal: 1600, total: 1600, paid: 1600 });
const cutF = await saleFindings(cut, products, (p) => p === 'pos.price_edit', { maxDiscount: 10 });
check('a price cut by a role with "Change prices" counts towards its discount limit', cutF.map((f) => f.kind).join(',') === 'discount-limit' && /of which 400 by prices below the list price/.test(cutF[0].detail), cutF[0]?.detail);
check('…and is not flagged without a limit', (await saleFindings(cut, products, (p) => p === 'pos.price_edit', { maxDiscount: null })).length === 0);
const { maxDiscountOf } = await import('../src/access.ts');
const roleDb = { roles: [{ id: 'cashier', permissions: ['pos.sell'], maxDiscount: 10 }, { id: 'stock', permissions: [], maxDiscount: '' }] };
check('a role\'s limit from Users & roles; none set = no limit; admins never limited', maxDiscountOf(roleDb, 'cashier') === 10 && maxDiscountOf(roleDb, 'stock') === null && maxDiscountOf(roleDb, 'pharmacist') === null && maxDiscountOf({ roles: [{ id: 'admin', maxDiscount: 1 }] }, 'admin') === null);

// step 22: insurance
const ins = (share, paid) => sale({ customerId: 'c1', paid, insurance: { insurerId: 'i1', insurer: 'Jubilee', share } });
check('an insured sale that adds up is not flagged', (await kinds(ins(1800, 200))) === '');
const bi = await saleFindings(ins(1900, 200), products, cashier);
check('an insurer share and co-pay above the total is flagged', bi.map((f) => f.kind).join() === 'insurance' && bi[0].amount === 100 && /Jubilee is billed 1,900/.test(bi[0].detail), bi[0]?.detail);
check('a negative insurer share is flagged', (await kinds(ins(-5, 2000))) === 'insurance');
check('the insurer\'s share is not credit: a client with a credit limit is not flagged for it', (await saleFindings(ins(1800, 200), products, cashier, { credit: { limit: 100, owed: 0 } })).length === 0);
check('the insurer share is part of the money view (changing it is a sale edit); an uninsured sale\'s view is unchanged', moneyView(ins(1800, 200)) !== moneyView(ins(1700, 200)) && moneyView(sale()) === moneyView({ ...sale(), insurance: undefined }) && !moneyView(sale()).includes('i1'));

// 2026-11 audit: the stock a sale or refund moved, against that sale
const mv = (type, qty, productId = 'p1') => ({ id: type + qty + productId, type, qty, productId, ref: 'R1' });
check('a sale\'s own stock changes are fine', stockFindings('R1', [mv('Sale', -2)], base).length === 0);
check('stock for a receipt the cloud doesn\'t have is flagged', stockFindings('R9', [mv('Sale', -2)], null).map((f) => f.kind).join() === 'stock');
check('more taken out than the sale has is flagged', stockFindings('R1', [mv('Sale', -5)], base).length === 1);
check('a medicine not on the sale is flagged', stockFindings('R1', [mv('Sale', -1, 'p9')], base).length === 1);
check('stock put back for a sale that is not refunded is flagged', stockFindings('R1', [mv('Refund', 2)], base).length === 1);
check('a refund of a refunded sale is fine', stockFindings('R1', [mv('Refund', 2)], { ...base, status: 'refunded' }).length === 0);
// kits (1.10.0): a kit line is priced at its fixed price, else the sum of its components; its stock is its components'
const kp = new Map([...products, ['kit1', { name: 'Test Kit', kit: { items: [{ productId: 'p1', qty: 2 }, { productId: 'p2', qty: 1 }, { service: true, name: 'Fee', price: 300 }] }, updatedAt: '2026-01-01T00:00:00Z' }],
  ['kit2', { name: 'Fixed Kit', kit: { items: [{ productId: 'p1', qty: 1 }], price: 1500 }, updatedAt: '2026-01-01T00:00:00Z' }]]);
const kitLine = (id, price, comps) => ({ id, name: 'Kit', qty: 1, price, kit: { components: comps } });
const kk = async (s) => (await saleFindings(s, kp, cashier)).map((f) => f.kind).sort().join(',');
check('a kit sold at the sum of its components is fine (2×1000 + 500 + 300)', (await kk(sale({ items: [kitLine('kit1', 2800, [{ id: 'p1', qty: 2 }, { id: 'p2', qty: 1 }])], subtotal: 2800, total: 2800, paid: 2800 }))) === '');
check('a kit sold below that by a role without "Change prices" is flagged', (await kk(sale({ items: [kitLine('kit1', 2000, [])], subtotal: 2000, total: 2000, paid: 2000 }))) === 'price');
check('a kit with a fixed price is checked against it', (await kk(sale({ items: [kitLine('kit2', 1500, [])], subtotal: 1500, total: 1500, paid: 1500 }))) === '' && (await kk(sale({ items: [kitLine('kit2', 1000, [])], subtotal: 1000, total: 1000, paid: 1000 }))) === 'price');
const ksale = { ...base, items: [kitLine('kit1', 2800, [{ id: 'p1', qty: 2 }, { id: 'p2', qty: 1 }])] };
check('stock taken for a kit\'s components is not flagged', stockFindings('R1', [mv('Sale', -2, 'p1'), mv('Sale', -1, 'p2')], ksale).length === 0);
check('…more than the kit holds is', stockFindings('R1', [mv('Sale', -3, 'p1')], ksale).length === 1);
// branch prices (1.46): a sale at a branch with its own retail price is checked against that price while the setting is on
{
  const bp = new Map([['p1', { name: 'Amox', price: 1000, wholesale: 800, branchPrice: { b2: 1200, b3: 900 }, updatedAt: '2026-01-01T00:00:00Z' }]]);
  const at = (branchId, price, settings, type = 'retail') => saleFindings(sale({ branchId, type, items: [{ id: 'p1', name: 'Amox', qty: 2, price }], subtotal: price * 2, total: price * 2, paid: price * 2 }), bp, cashier, { settings }).then((f) => f.map((x) => x.kind).join(','));
  const on = { branchPrices: true };
  check('a sale at the branch price (cheaper than usual) is not flagged', (await at('b3', 900, on)) === '');
  check('…below the branch price is', (await at('b3', 800, on)) === 'price');
  check('…below a dearer branch price is', (await at('b2', 1000, on)) === 'price');
  check('another branch is checked against the usual price', (await at('main', 900, on)) === 'price');
  check('with the setting off, the usual price counts', (await at('b3', 900, { branchPrices: false })) === 'price');
  check('…and with no settings sent', (await at('b3', 900, undefined)) === 'price');
  check('wholesale keeps the wholesale price', (await at('b2', 800, on, 'wholesale')) === '');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
