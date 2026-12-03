// The screens' queries and commands (app/api.ts) over the fictional demo pharmacy (app/demo.ts): every query runs,
// the demo is deterministic and consistent, and permissions hold at this boundary too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { api, NotSignedIn, type Env } from '../src/app/api.ts';
import { seedDemo, DEMO_NOW, DEMO_TODAY, DEMO_STAFF } from '../src/app/demo.ts';
import { listRecords } from '../src/data/records.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';

function demo(userId = 'demo-manager'): Env {
  const db = openNodeSqlite();
  seedDemo(db);
  let n = 0;
  return { db, now: () => DEMO_NOW, today: () => DEMO_TODAY, uid: () => `t-${++n}`, session: { userId, branchId: 'main', till: 1, demo: true } };
}

test('the demo pharmacy is the same every time, and refuses a device that holds another pharmacy', () => {
  const a = demo(), b = demo();
  const sig = (e: Env) => e.db.all<{ t: string; n: number }>('SELECT t, COUNT(*) n FROM records GROUP BY t ORDER BY t');
  assert.deepEqual(sig(a), sig(b));
  assert.deepEqual(api.dashboard(a), api.dashboard(b));
  const other = openNodeSqlite();
  seedDemo(other);
  other.run("DELETE FROM kv WHERE key = 'demo'");
  assert.throws(() => seedDemo(other), /already holds a pharmacy/);
});

test('every query answers on the demo, and the figures tie up', () => {
  const env = demo();
  const inv = api.inventory(env);
  assert.equal(inv.length, 60);
  assert.ok(inv.every((p) => p.stock >= 0), 'the demo never oversells');
  const dash = api.dashboard(env);
  assert.ok(dash.today.count > 0 && dash.outOf > 0 && dash.low > 0 && dash.expiring > 0 && dash.expired === 1);
  const card = api.stockCard(env, inv[0]!.id)!;
  assert.equal(card.moves[0]!.balance, inv[0]!.stock, 'the stock card balance is the inventory figure');
  assert.equal(card.batches.reduce((a, b) => a + b.qty, 0), inv[0]!.stock);
  const today = api.sales(env, { from: DEMO_TODAY, to: DEMO_TODAY });
  assert.equal(Math.round(today.total ?? 0), Math.round(dash.today.total));
  const rep = api.report(env, '2026-11-01', '2026-11-30');
  assert.ok(rep.receipts > 300 && rep.profit > 0 && rep.expenses > 0);
  assert.equal(rep.byPayment.reduce((a, p) => a + p.amount, 0), rep.total);
  const sale = api.sale(env, today.rows[0]!.id)!;
  assert.ok(sale.canRefund && (sale.sale['items'] as unknown[]).length > 0);
  for (const q of [api.customers, api.suppliers, api.purchases, api.audit, api.refused, api.status, api.staff, api.session] as ((e: Env) => unknown)[]) assert.ok(q(env));
  assert.ok(api.expenses(env, '2026-11').length > 0);
  assert.ok(api.shifts(env).list.length > 0);
  assert.equal(api.expiry(env, 0)[0]!.level, 'expired');
});

test('commands go through the business rules: a sale, a return, a shift close', async () => {
  const env = demo('demo-cashier');
  const para = api.inventory(env).find((p) => p.name.startsWith('Paracetamol'))!;
  const r = api.sell(env, { id: 'sale-1', type: 'retail', payment: 'Cash', paid: 1000 as Minor, lines: [{ productId: para.id, name: para.name, price: 100 as Minor, qty: toMicro(10) }] });
  assert.match(String(r.sale['number']), /^R-SUN-01-\d{6}$/);
  assert.equal(api.inventory(env).find((p) => p.id === para.id)!.stock, para.stock - 10);
  assert.equal(api.status(env).waiting, 3, 'sale, movement and counter wait for the cloud');
  await assert.rejects(api.returnSale(env, 'sale-1', [{ line: 0, qty: 1 }], 'x'), /may not/, 'a cashier cannot return');
  const shift = api.shifts(env).open!;
  assert.ok(shift.expected >= 50000 + 1000);
  api.closeShift(env, (shift.expected) as Minor);
  assert.equal(api.shifts(env).list[0]!.variance, 0);
});

test('no session, or a disabled account, is refused', () => {
  const env = demo();
  delete env.session;
  assert.throws(() => api.dashboard(env), NotSignedIn);
  assert.equal(api.session(env).signedIn, false);
  assert.equal(api.staff(env).length, DEMO_STAFF.length);
  const e2 = demo('nobody');
  assert.throws(() => api.inventory(e2), NotSignedIn);
  assert.ok(listRecords(e2.db, 'users').length === 5);
});
