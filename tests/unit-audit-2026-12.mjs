// The 2026-12 audit's rules: batch recall, running balances, dead stock, reorder levels, the expiry offer, a second
// look at dates and amounts, payments and record shapes in the cloud, damaged notes.
//   node unit-audit-2026-12.mjs
import { stockLedger, openingOf, OPENING } from '../src/stockledger.ts';
import { recalledBatches, recallRows, callList } from '../src/recall.ts';
import { deadStock } from '../src/deadstock.ts';
import { soldPerDay, expiryOffer } from '../src/proinsight.ts';
import { dateWarning, amountWarning, overpaid, largeCash } from '../src/entrychecks.ts';
import { decide, shaped } from '../worker/policy.ts';
import { readable } from '../src/notes.ts';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && x !== '' ? '  ' + JSON.stringify(x) : ''}`); };
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();

// ---- running balances ----
const mv = (id, date, qty, more = {}) => ({ id, productId: 'm', branchId: 'main', date, qty, type: 'Sale', ...more });
const recent = [mv('b', '2026-12-02T10:00:00Z', -30), mv('a', '2026-11-03T10:00:00Z', -10), mv('x', '2026-12-01T00:00:00Z', -5, { productId: 'other' }), mv('y', '2026-12-01T00:00:00Z', -5, { branchId: 'b2' })];
const old = mv('open', '2026-08-01T08:00:00Z', 380, { type: 'Opening stock' });
const win = { W: '2026-11-01', stock: [{ branch: 'main', batch: 'b1', product: 'm', qty: 300 }, { branch: 'main', batch: 'b2', product: 'm', qty: 80 }, { branch: 'b2', batch: 'b1', product: 'm', qty: 7 }] };
const part = stockLedger({ movements: recent, _window: win }, { productId: 'm' });
check('a device with recent history starts from the balance brought forward', part[0].type === OPENING && part[0].bal === 380, part[0]);
check('…and ends at the stock, not below zero', part.at(-1).bal === 340 && part.length === 3, part.map((l) => l.bal));
check('…per branch', openingOf({ _window: win }, 'm', 'b2') === 7);
const whole = stockLedger({ movements: [...recent, old], _window: win }, { productId: 'm', whole: true });
check('with every line fetched it counts from zero to the same stock', whole[0].bal === 380 && whole.at(-1).bal === 340 && !whole.some((l) => l.opening), whole.map((l) => l.bal));
check('an old movement the device still holds is not counted twice', stockLedger({ movements: [...recent, old], _window: win }, { productId: 'm' }).at(-1).bal === 340);
check('without a window nothing changes', stockLedger({ movements: [...recent, old] }, { productId: 'm' }).at(-1).bal === 340);

// ---- recall ----
const batches = [{ id: 'b1', productId: 'm', batch: 'LOT-7' }, { id: 'b2', productId: 'k', batch: 'other' }];
const sale = (id, more) => ({ id, number: 'R' + id, date: ago(5), status: 'completed', items: [{ id: 'm', name: 'Med', qty: 2, price: 10, alloc: [{ batchId: 'b1', qty: 2 }] }], ...more });
const sales = [sale('1', { customerId: 'c1' }), sale('2', { customerId: 'walk-in', customerName: 'Walk-in Customer', date: ago(70) }), sale('3', { status: 'refunded' }),
  sale('4', { customerId: 'c2', items: [{ id: 'kit', name: 'Kit', qty: 1, kit: { components: [{ id: 'm', alloc: [{ batchId: 'b1', qty: 3 }] }] } }] }),
  sale('5', { customerId: 'c3' }), sale('6', { customerId: 'c3', returnOf: '5', items: [{ id: 'm', name: 'Med', qty: -2, price: 10, alloc: [{ batchId: 'b1', qty: -2 }] }] })];
const hit = recalledBatches({ batches }, [{ id: 'm' }, { id: 'z', batch: 'lot-7 ' }], ' lot-7');
check('a batch is found whatever its capitals, and a medicine that carries it without a batch record', hit.map((b) => b.id).join() === 'b1,lb-z', hit);
const rows = recallRows(sales, hit);
check('every sale from the batch, a kit\'s too, never a refunded one', rows.length === 5 && !rows.some((r) => r.s.id === '3'), rows.map((r) => r.s.id));
const people = callList(rows, [{ id: 'c1', name: 'Grace', phone: '0772' }, { id: 'c2', name: 'Peter', phone: '' }, { id: 'c3', name: 'Zed', phone: '1' }]);
check('the call list: one line a person, those with a phone first', people.map((p) => p.name).join() === 'Grace,Peter,Walk-in Customer', people);
check('someone who returned all of it need not be called', !people.some((p) => p.name === 'Zed'));
check('a medicine without batch records is found by its sales', recallRows([sale('9', { items: [{ id: 'z', name: 'Z', qty: 1, alloc: [{ batchId: null, qty: 1 }] }] })], hit).length === 1);

// ---- dead stock, offers ----
const P = [{ id: 'new', stock: 5, cost: 10 }, { id: 'dead', stock: 5, cost: 10 }, { id: 'sold', stock: 5, cost: 10 }, { id: 'never', stock: 1, cost: 1 }];
const dead = deadStock(P, new Map([['sold', ago(3)], ['dead', ago(200)]]), { batches: [{ productId: 'new', received: ago(1).slice(0, 10) }, { productId: 'dead', received: ago(300).slice(0, 10) }], movements: [], days: 90 });
check('a medicine that came yesterday is not dead stock; one idle for 200 days is', dead.map((r) => r.p.id).join() === 'dead,never', dead.map((r) => r.p.id));
const quick = Array.from({ length: 30 }, (_, i) => ({ status: 'completed', branchId: 'main', date: ago(i * 0.9), items: [{ id: 'm', qty: 4, price: 1 }] }));
check('the expiry offer counts real sales (sale lines carry `id`)', soldPerDay(quick, 'm') === 4 && soldPerDay(quick, 'm', { branchId: 'b2' }) === 0, soldPerDay(quick, 'm'));
const b = [{ id: 'b', qty: 40, expiry: new Date(Date.now() + 25 * 864e5).toISOString().slice(0, 10) }];
check('stock that will sell in time gets no discount idea; stock that will not does', expiryOffer({ price: 100, cost: 50 }, b, 4) === null && expiryOffer({ price: 100, cost: 50 }, b, 0.1)?.pct === 25);

// ---- a second look ----
check('dates: the future and over a year ago are asked about, today is not', !!dateWarning('2030-01-01', '2026-12-28') && !!dateWarning('1990-01-01', '2026-12-28') && !dateWarning('2026-12-28', '2026-12-28') && !dateWarning('2025-12-28', '2026-12-28'));
check('amounts: a billion, or far above what was recorded before', !!amountWarning(999999999999) && !!amountWarning(5000000, [10000, 20000, 5000, 8000, 9000]) && !amountWarning(5000000, [10000]) && !amountWarning(150000, [10000, 20000, 5000, 8000, 9000]));
check('an overpayment is what goes above the debt', overpaid(500, 200) === 300 && overpaid(100, 200) === 0 && overpaid(50, -10) === 50);
check('a large cash sale: 5 million unless the pharmacy chose, 0 = never', largeCash(5e6, {}) && !largeCash(4e6, {}) && !largeCash(9e9, { cashConfirmAbove: 0 }) && largeCash(100, { cashConfirmAbove: 100 }));

// ---- the cloud ----
const as = (...perms) => (rec, before = null, deleted = false) => decide({ t: 'payments', id: 'p', rec, deleted }, before, 'x', (p) => perms.includes(p)).then((r) => r.ok);
const seller = as('customers'), buyer = as('suppliers'), finance = as('finance');
check('a customer payment above 0 is accepted from whoever keeps customers', await seller({ kind: 'customer', amount: 500 }));
check('a negative or empty payment is refused, from Finance too', !(await seller({ kind: 'customer', amount: -500000 })) && !(await finance({ kind: 'customer', amount: 0 })) && !(await finance({ kind: 'loan', amount: 'x' })));
check('…and a stored one can\'t be made negative', !(await finance({ kind: 'customer', amount: -5 }, { kind: 'customer', amount: 5 })) && await finance({ kind: 'customer', amount: 6 }, { kind: 'customer', amount: 5 }));
check('each kind has its own switch', !(await seller({ kind: 'supplier', amount: 5 })) && await buyer({ kind: 'supplier', amount: 5 }) && !(await buyer({ kind: 'customer', amount: 5 })) && !(await seller({ kind: 'loan', amount: 5 })) && await finance({ kind: 'loan', amount: 5 }));
{ const cash = (rec) => decide({ t: 'cashMoves', id: 'c', rec }, null, 'x', (p) => p === 'shifts').then((v) => v.ok);
  check('cash in or out of a drawer: above 0, with a direction (30 Dec 2026)', await cash({ kind: 'out', amount: 500 }) && await cash({ kind: 'in', amount: 1 }) && !(await cash({ kind: 'out', amount: -500 })) && !(await cash({ kind: 'out', amount: 0 })) && !(await cash({ amount: 500 }))); }
check('Finance may still remove a wrong payment', await finance(null, { kind: 'customer', amount: -5 }, true));
check('a note without its blocks or a delivery without its lines is stored with an empty list, a broken line is dropped', shaped('notes', { title: 'x' }).blocks.length === 0 && shaped('purchases', { total: 1 }).items.length === 0 && shaped('sales', { items: [null, { id: 'a' }] }).items.length === 1);
const fine = { items: [{ id: 'a' }] };
check('…a good record is left as it is, and something that is no record is refused', shaped('sales', fine) === fine && shaped('products', null) === null && shaped('products', []) === null);

// ---- a damaged note still opens ----
const n = readable({ id: 'n', title: 'Old', body: 'Fridge' });
check('a note stored without blocks shows its text', n.blocks.length === 1 && n.blocks[0].text === 'Fridge' && n.blocks[0].type === 'text');
const good = { id: 'g', blocks: [{ id: '1', type: 'text', text: '' }] };
check('a good note is left as it is', readable(good) === good);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
