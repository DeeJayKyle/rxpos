// The till's checks as the live POS makes them (src/pages/POS.jsx checkout/finalize), enforced where the sale is
// saved: the role's discount ceiling, the controlled drugs register, clinical safety, credit limits, a GS1 scan's
// batch first, built-in roles changed by the pharmacy, and the missed-sale note. Each record is checked against the
// live cloud's write policy (worker/policy.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
// @ts-ignore -- live modules, plain JavaScript, imported read-only
import { decide } from '../../worker/policy.js';
// @ts-ignore
import { maxDiscountOf, permissionsOf } from '../../src/access.js';
// @ts-ignore
import { overLimit } from '../../src/credit.js';
import { openNodeSqlite } from '../src/data/node-sqlite.ts';
import { migrate } from '../src/data/schema.ts';
import { listRecords, putRecord } from '../src/data/records.ts';
import { recordSale, SaleRefused, type SaleCtx, type SaleInput } from '../src/data/sale.ts';
import { receiveStock, saveParty, saveProduct } from '../src/data/ops.ts';
import { roleOf, api as API, type Env } from '../src/app/api.ts';
import { toMicro, type Minor } from '../src/domain/money.ts';
import { BUILT_IN_ROLES } from '../src/domain/permissions.ts';

const T0 = '2026-12-02T09:00:00.000Z';
const role = (id: string) => BUILT_IN_ROLES.find((r) => r.id === id)!;
const ctx = (r = 'manager', over: Partial<SaleCtx> = {}): SaleCtx => ({
  user: { id: 'u-' + r, name: r[0]!.toUpperCase() + r.slice(1) + ' One', role: role(r) }, branchId: 'main', till: 2, decimals: 0,
  today: '2026-12-02', now: T0, uid: randomUUID, ...over,
});
const canOf = (r: string) => (p: string) => r === 'admin' || (role(r).permissions as readonly string[]).includes(p);

function fresh() {
  const db = openNodeSqlite();
  migrate(db);
  putRecord(db, { txn: 's', at: T0, uid: randomUUID }, 'branches', { id: 'main', name: 'Main', code: 'MAI' });
  const para = saveProduct(db, ctx(), { name: 'Paracetamol 500mg', generic: 'paracetamol', price: 500 as Minor, cost: 200 as Minor });
  const amox = saveProduct(db, ctx(), { name: 'Amoxicillin 250mg', generic: 'amoxicillin', price: 1200 as Minor, cost: 600 as Minor, rx: true });
  const morph = saveProduct(db, ctx(), { name: 'Morphine 10mg', generic: 'morphine', price: 3000 as Minor, cost: 1500 as Minor, rx: true, controlled: true });
  receiveStock(db, ctx(), { supplierId: 's', invoice: 'INV-1', date: '2026-12-01', paid: 0 as Minor, lines: [
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(50), cost: 200 as Minor, batch: 'PS1', expiry: '2027-01-31' },
    { productId: para.id, name: 'Paracetamol 500mg', qty: toMicro(50), cost: 200 as Minor, batch: 'PL1', expiry: '2028-06-30' },
    { productId: amox.id, name: 'Amoxicillin 250mg', qty: toMicro(20), cost: 600 as Minor, batch: 'AX1', expiry: '2027-08-31' },
    { productId: morph.id, name: 'Morphine 10mg', qty: toMicro(10), cost: 1500 as Minor, batch: 'MO1', expiry: '2027-08-31' },
  ] });
  const allergic = saveParty(db, ctx(), 'customers', { name: 'Fictional Client A', phone: '+256 700 000 001', allergies: 'Penicillin', creditLimit: 5000 as Minor });
  return { db, para, amox, morph, allergic };
}
const sale = (o: Partial<SaleInput> & Pick<SaleInput, 'lines'>): SaleInput => ({ id: randomUUID(), type: 'retail', payment: 'Cash', paid: o.lines.reduce((a, l) => a + (l.price * l.qty) / 1e6, 0) as Minor, ...o });
const refusal = (f: () => unknown) => { try { f(); } catch (e) { assert.ok(e instanceof SaleRefused, String(e)); return e; } return assert.fail('not refused'); };

test("the role's discount ceiling: the live rule (src/access.js maxDiscountOf), the live words, nothing saved", () => {
  const { db, para } = fresh();
  putRecord(db, { txn: 'r', at: T0, uid: randomUUID }, 'roles', { id: 'pharmacist', name: 'Pharmacist', permissions: [...role('pharmacist').permissions], maxDiscount: 10, permsVersion: 3 });
  const roles = { roles: listRecords(db, 'roles') };
  assert.equal(maxDiscountOf(roles, 'pharmacist'), 10);
  assert.equal(maxDiscountOf(roles, 'admin'), null);
  const c = ctx('pharmacist', { maxDiscountPct: maxDiscountOf(roles, 'pharmacist') });
  const lines = [{ productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(20) }];
  const e = refusal(() => recordSale(db, c, sale({ lines, discount: 1001 as Minor, paid: 8999 as Minor })));
  assert.equal(e.message, 'Your role may give at most 10% discount (1000 on this sale)');
  assert.equal(listRecords(db, 'sales').length, 0);
  const ok = recordSale(db, c, sale({ lines, discount: 1000 as Minor, paid: 9000 as Minor }));
  assert.equal(ok.sale['discount'], 1000);
});

test('a controlled drug is sold only with the register details, kept on the sale as the live app keeps them', async () => {
  const { db, morph, para } = fresh();
  const lines = [{ productId: morph.id, name: 'Morphine 10mg', price: 3000 as Minor, qty: toMicro(2) }, { productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(2) }];
  const e = refusal(() => recordSale(db, ctx(), sale({ lines })));
  assert.equal((e as SaleRefused).needs, 'controlled');
  refusal(() => recordSale(db, ctx(), sale({ lines, controlled: { patient: 'P', idNo: '', prescriber: 'Dr X', prescriberReg: '', rxNo: '1' } })));
  const r = recordSale(db, ctx(), sale({ lines, controlled: { patient: ' Fictional Patient ', idNo: '0700', prescriber: 'Dr Fictional', prescriberReg: '', rxNo: 'RX-9' } }));
  assert.deepEqual(r.sale['controlled'], { patient: 'Fictional Patient', idNo: '0700', prescriber: 'Dr Fictional', prescriberReg: '', rxNo: 'RX-9' });
  const items = r.sale['items'] as { controlled?: boolean }[];
  assert.equal(items[0]!.controlled, true);
  assert.equal(items[1]!.controlled, undefined);
  assert.deepEqual(await decide({ t: 'sales', id: r.sale.id, rec: r.sale }, null, 'manager', canOf('manager')), { ok: true });
});

test('a major allergy needs the pharmacist\'s reason (src/clinical.js), written to the audit log as the live app writes it', () => {
  const { db, amox, allergic } = fresh();
  const lines = [{ productId: amox.id, name: 'Amoxicillin 250mg', price: 1200 as Minor, qty: toMicro(10) }];
  const who = { customerId: allergic.id, customerName: 'Fictional Client A' };
  const e = refusal(() => recordSale(db, ctx(), sale({ lines, ...who })));
  assert.equal((e as SaleRefused).needs, 'safetyReason');
  assert.equal(e.message, 'Amoxicillin 250mg: penicillin allergy recorded for Fictional Client A');
  refusal(() => recordSale(db, ctx(), sale({ lines, ...who, safetyReason: 'ok' })));
  const r = recordSale(db, ctx(), sale({ lines, ...who, safetyReason: 'Tolerated before, prescriber confirmed' }));
  const a = listRecords(db, 'audit').find((x) => x['action'] === 'Clinical warning overridden')!;
  assert.equal(a['details'], `${String(r.sale['number'])}: Amoxicillin 250mg: penicillin allergy recorded for Fictional Client A · Tolerated before, prescriber confirmed`);
  // walk-in: nothing to check against
  recordSale(db, ctx(), sale({ lines }));
});

test('credit over the limit (src/credit.js): a reason from anyone without Finance, Finance goes on; both audited', () => {
  const { db, para, allergic } = fresh();
  const lines = (n: number) => [{ productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(n) }];
  const who = { customerId: allergic.id, customerName: 'Fictional Client A', payment: 'Credit' as const, paid: 0 as Minor };
  // walk-in may not buy on credit (live words)
  assert.equal(refusal(() => recordSale(db, ctx('pharmacist'), sale({ lines: lines(1), payment: 'Credit', paid: 0 as Minor }))).message, 'Select a registered customer for a credit sale');
  recordSale(db, ctx('pharmacist'), sale({ lines: lines(8), ...who })); // 4000 of 5000
  assert.deepEqual(overLimit({ limit: 5000, owed: 4000, total: 2000, tendered: 0 }), { limit: 5000, owed: 4000, adds: 2000 });
  const e = refusal(() => recordSale(db, ctx('pharmacist'), sale({ lines: lines(4), ...who })));
  assert.equal((e as SaleRefused).needs, 'creditOverReason');
  assert.match(e.message, /^Fictional Client A owes 4000\. This sale adds 2000 on credit, over the limit of 5000\./);
  const r = recordSale(db, ctx('pharmacist'), sale({ lines: lines(4), ...who, creditOverReason: 'Pays on Friday' }));
  assert.deepEqual(r.sale['creditOver'], { limit: 5000, owed: 4000, adds: 2000, reason: 'Pays on Friday' });
  const f = recordSale(db, ctx('manager'), sale({ lines: lines(2), ...who }));
  assert.equal((f.sale['creditOver'] as { finance?: boolean }).finance, true);
  const audits = listRecords(db, 'audit').filter((x) => x['action'] === 'Credit limit exceeded').map((x) => String(x['details'])).sort();
  assert.equal(audits.length, 2);
  assert.ok(audits.some((x) => x.endsWith('owed 4000, + 2000 on credit, limit 5000 · Pays on Friday')));
});

test("a GS1 scan's batch is taken first (src/fefo.js preferFirst); otherwise first expiry first out", () => {
  const { db, para } = fresh();
  const late = listRecords(db, 'batches').find((b) => b['batch'] === 'PL1')!;
  const line = { productId: para.id, name: 'Paracetamol 500mg', price: 500 as Minor, qty: toMicro(3) };
  const fefo = recordSale(db, ctx(), sale({ lines: [line] }));
  assert.equal((fefo.sale['items'] as { alloc: { batch: string }[] }[])[0]!.alloc[0]!.batch, 'PS1');
  const scanned = recordSale(db, ctx(), sale({ lines: [{ ...line, preferBatch: late.id }] }));
  assert.equal((scanned.sale['items'] as { alloc: { batch: string }[] }[])[0]!.alloc[0]!.batch, 'PL1');
});

test("a built-in role the pharmacy changed is used as changed (src/access.js rolesOf), as in the live app", () => {
  const { db } = fresh();
  putRecord(db, { txn: 'r', at: T0, uid: randomUUID }, 'roles', { id: 'cashier', name: 'Till staff', permissions: ['pos.sell', 'pos.discount'], permsVersion: 3 });
  const r = roleOf(db, 'cashier');
  assert.equal(r.name, 'Till staff');
  assert.deepEqual([...r.permissions].sort(), [...(permissionsOf({ roles: listRecords(db, 'roles') }, 'cashier') as Set<string>)].sort());
  assert.ok(r.permissions.includes('pos.discount'));
  assert.equal(roleOf(db, 'admin').permissions.length, (permissionsOf({ roles: [] }, 'admin') as Set<string>).size);
});

test('"Customer asked: note it" writes the live missed-sale note (src/missed.js), accepted by the cloud', async () => {
  const { db, para } = fresh();
  db.run("INSERT INTO records (t, id, data, updated_at) VALUES ('users', 'u1', ?, '')", JSON.stringify({ id: 'u1', name: 'Fictional Cashier', role: 'cashier' }));
  const env = { db, session: { userId: 'u1', branchId: 'main', till: 2, demo: true }, today: () => '2026-12-02', now: () => T0, uid: randomUUID } as unknown as Env;
  const rec = API.noteMissed(env, { productId: para.id, name: 'Paracetamol 500mg' });
  assert.equal(rec['user'], 'Fictional Cashier');
  assert.equal(rec['reason'], 'out');
  assert.equal(listRecords(db, 'missedSales').length, 1);
  assert.deepEqual(await decide({ t: 'missedSales', id: rec.id, rec }, null, 'cashier', canOf('cashier')), { ok: true });
  assert.throws(() => API.noteMissed(env, {}), /Type what the customer asked for/);
});
