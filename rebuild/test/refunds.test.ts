// Sales History and the refund sheet (src/pages/Sales.jsx, src/components/RefundSheet.jsx) through the screens' API:
// who sees which sales, the search and filters, whole refunds vs credit notes, today's refusals in today's words, and a
// manager's PIN or password over the refund limit, checked on this device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { api, type Env } from '../src/app/api.ts';
import { seedDemo, seedDemoApprovals, DEMO_NOW, DEMO_TODAY, DEMO_APPROVER_PIN } from '../src/app/demo.ts';
import { getRecord, listRecords, type Rec } from '../src/data/records.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';

async function demo() {
  const db = openNodeSqlite();
  seedDemo(db);
  await seedDemoApprovals(db, Date.parse(DEMO_NOW));
  let n = 0;
  const as = (userId: string): Env => ({ db, now: () => DEMO_NOW, today: () => DEMO_TODAY, uid: () => `t-${userId}-${++n}`, session: { userId, branchId: 'main', till: 1, demo: true } });
  return { db, as };
}
/** a cash sale by the manager of `qty` of the demo's dearest medicine, at its price */
function bigSale(env: Env, qty: number, id = 'big-1') {
  const p = api.till(env).products.filter((x) => x.stock >= qty).sort((a, b) => b.price - a.price)[0]!;
  const total = p.price * qty;
  return { p, r: api.sell(env, { id, type: 'retail', payment: 'Cash', paid: total as Minor, lines: [{ productId: p.id, name: p.name, price: p.price as Minor, qty: toMicro(qty) }] }) };
}
const auditsOf = (env: Env, action: string) => listRecords(env.db, 'audit').filter((a) => a['action'] === action).map((a) => String(a['details']));

test('without "See all sales" a person sees only their own receipts from today, with no total', async () => {
  const { as } = await demo();
  const mgr = as('demo-manager'), cashier = as('demo-cashier');
  const all = api.sales(mgr, {});
  assert.ok(all.allSales && all.total !== null && all.rows.length > 50);
  const own = api.sales(cashier, {});
  assert.equal(own.allSales, false);
  assert.equal(own.total, null, 'no day total without sales.view');
  assert.ok(own.rows.every((r) => r.cashier === 'Ann Namuli' && r.date.slice(0, 10) === DEMO_TODAY));
  // the search reaches medicine names, filters narrow by cashier and status
  const name = String(((listRecords(mgr.db, 'sales')[0]!['items'] as Rec[])[0]!)['name']);
  assert.ok(api.sales(mgr, { q: name.slice(0, 6) }).rows.length > 0);
  const c = all.options.cashier[0]!;
  assert.ok(api.sales(mgr, { cashier: c }).rows.every((r) => r.cashier === c));
  assert.ok(api.sales(mgr, { status: 'refunded' }).rows.every((r) => r.status === 'refunded'));
});

test('a whole refund marks the sale refunded; a part return is a credit note; whole after part is refused', async () => {
  const { as } = await demo();
  const mgr = as('demo-manager');
  const { r } = bigSale(mgr, 4, 'w-1');
  await api.returnSale(mgr, r.sale.id, null, 'Customer returned it');
  const s = getRecord(mgr.db, 'sales', r.sale.id)!;
  assert.equal(s['status'], 'refunded');
  assert.equal(s['refundReason'], 'Customer returned it');
  assert.ok(auditsOf(mgr, 'Refund').some((d) => d.startsWith(`${String(s['number'])} · `) && d.endsWith(' · Customer returned it')));
  await assert.rejects(api.returnSale(mgr, r.sale.id, null, 'again'), /already refunded; nothing was changed/);
  // part of another sale: a credit note, the sale itself unchanged
  const b = bigSale(mgr, 4, 'p-1').r;
  const cn = await api.returnSale(mgr, b.sale.id, [{ line: 0, qty: 1 }], 'Wrong price or quantity');
  assert.match(String(cn['number']), /CN/);
  assert.equal(cn['returnOf'], b.sale.id);
  assert.notEqual(getRecord(mgr.db, 'sales', b.sale.id)!['status'], 'refunded');
  assert.ok(auditsOf(mgr, 'Return').some((d) => d.startsWith(`${String(cn['number'])} of ${String(b.sale['number'])}: 1 × `)));
  await assert.rejects(api.returnSale(mgr, b.sale.id, null, 'all'), /Part of .* was returned in the meantime; nothing was changed\. Open it again to return what is left\./);
  const det = api.sale(mgr, b.sale.id)!;
  assert.equal(det.returns.length, 1);
  assert.equal(det.canRefund, true, 'what is left can still be returned');
  // the list shows the credit note as a return of the sale, and the total is net of it
  const list = api.sales(mgr, { q: String(cn['number']) });
  assert.equal(list.rows[0]!.returnOfNumber, String(b.sale['number']));
});

test('over the limit, a pharmacist needs a manager\'s PIN or password; a manager does not', async () => {
  const { as } = await demo();
  const mgr = as('demo-manager'), ph = as('demo-pharmacist');
  const { r } = bigSale(mgr, 40, 'a-1');
  assert.ok(Number(r.sale['total']) > 100000, 'the test sale is over the default limit');
  const det = api.sale(ph, r.sale.id)!;
  assert.equal(det.approval?.limit, 100000);
  assert.deepEqual(det.approval?.approvers.map((a) => a.name).sort(), ['Grace Achieng', 'Peter Okello']);
  assert.equal(api.sale(mgr, r.sale.id)!.approval, null, 'a manager is not asked');
  await assert.rejects(api.returnSale(ph, r.sale.id, null, 'Sold twice by mistake'), /A manager must approve a refund over/);
  await assert.rejects(api.returnSale(ph, r.sale.id, null, 'Sold twice by mistake', { userId: 'demo-manager', secret: '9999' }), /That PIN or password is not right for Peter Okello\./);
  await assert.rejects(api.returnSale(ph, r.sale.id, null, 'x', { userId: 'demo-cashier', secret: DEMO_APPROVER_PIN }), /Choose the manager and enter their PIN or password\./, 'a cashier cannot approve');
  assert.notEqual(getRecord(ph.db, 'sales', r.sale.id)!['status'], 'refunded', 'nothing changed');
  await api.returnSale(ph, r.sale.id, null, 'Sold twice by mistake', { userId: 'demo-manager', secret: DEMO_APPROVER_PIN });
  const s = getRecord(ph.db, 'sales', r.sale.id)!;
  assert.equal(s['status'], 'refunded');
  assert.equal(s['refundApprovedBy'], 'Peter Okello');
  assert.ok(auditsOf(ph, 'Refund').some((d) => d.endsWith(' · Sold twice by mistake · approved by Peter Okello')));
  // the password works too
  const b = bigSale(mgr, 40, 'a-2').r;
  await api.returnSale(ph, b.sale.id, null, 'Customer returned it', { userId: 'demo-admin', secret: 'demo-admin-password' });
  assert.equal(getRecord(ph.db, 'sales', b.sale.id)!['refundApprovedBy'], 'Grace Achieng');
});
